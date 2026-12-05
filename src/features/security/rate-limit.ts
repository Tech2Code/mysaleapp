import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { headers } from "next/headers"
import { isSupabaseConfigured } from "@/lib/supabase/config"
import { getServerSupabase } from "@/lib/supabase/server"

export const RATE_LIMIT_MESSAGE = "Too many attempts. Please try again in a few minutes."

/**
 * Limits (max hits / window per scope) are defined in the database, in check_rate_limit() (migration 0021),
 * so a caller of the public RPC cannot choose its own. Scopes: track-order, promo-check (0091), submit-payment, update-delivery, password-reset (0040),
 * cancel-order, request-return, withdraw-return, place-order, login, pincode, address-change (0084). Migration 0088 bounds the table (expired rows go after 15 min; above ~500k rows unseen keys are not stored).
 */

// Set RATE_LIMIT_SALT in production: without a shared secret across serverless instances, each cold instance uses
// an unpredictable random salt rather than a public constant (so callers of the public RPC still can't precompute keys).
const FALLBACK_SALT =
  process.env.NODE_ENV === "production" && !process.env.RATE_LIMIT_SALT
    ? (() => {
        console.warn("[rate-limit] RATE_LIMIT_SALT is not set; using a per-instance random salt. Set RATE_LIMIT_SALT in the environment.")
        return randomBytes(32).toString("hex")
      })()
    : "mysaleapp-rl-v1"

const hash = (value: string) =>
  createHash("sha256")
    .update(`${process.env.RATE_LIMIT_SALT || FALLBACK_SALT}:${value}`)
    .digest("hex")
    .slice(0, 32)

/** The caller's IP from the platform's trusted header first; null when none is present (never a shared "unknown" bucket). */
async function clientIp(): Promise<string | null> {
  const h = await headers()
  const vercelIp = process.env.VERCEL === "1" ? h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : undefined
  if (vercelIp) return vercelIp
  // Only trust proxy-specific headers when explicitly deployed behind that proxy; otherwise a client can spoof them.
  if (process.env.TRUST_CF_IP === "1") {
    const cfIp = h.get("cf-connecting-ip")?.trim()
    if (cfIp) return cfIp
  }
  if (process.env.VERCEL === "1" || process.env.TRUST_PROXY_IP === "1") {
    const realIp = h.get("x-real-ip")?.trim()
    if (realIp) return realIp
  }
  if (process.env.TRUST_PROXY_IP !== "1") return null
  // Standard reverse proxies append the connecting client IP to X-Forwarded-For; the leftmost entry is client-controlled.
  const xff = h.get("x-forwarded-for")
  if (!xff) return null
  const parts = xff
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.at(-1) || null
}

/**
 * True when this caller (hashed IP, plus an optional extra part such as an email) has exceeded the limit for
 * `scope`. Call it BEFORE touching the database.
 * Fails open: if the limiter itself breaks, or no IP can be determined (and there is no `extra` to key on),
 * real customers are never blocked.
 */
export async function limited(scope: string, extra?: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false
  try {
    const ip = await clientIp()
    if (!ip && !extra) return false
    const supabase = await getServerSupabase()
    const cleanExtra = extra?.trim().toLowerCase() ?? ""
    const targetKey = hash(`${ip ?? "noip"}|${cleanExtra}`)
    if (ip && cleanExtra) {
      const ipKey = hash(`${ip}|`)
      const [ipRes, targetRes] = await Promise.all([
        supabase.rpc("check_rate_limit", { p_scope: scope, p_key: ipKey }),
        targetKey !== ipKey ? supabase.rpc("check_rate_limit", { p_scope: scope, p_key: targetKey }) : Promise.resolve({ data: true, error: null }),
      ])
      if (ipRes.error || targetRes.error) {
        console.warn(`[rate-limit] check failed for scope "${scope}"; allowing`)
        return false
      }
      return ipRes.data === false || targetRes.data === false
    }
    const { data, error } = await supabase.rpc("check_rate_limit", { p_scope: scope, p_key: targetKey })
    if (error) {
      console.warn(`[rate-limit] check failed for scope "${scope}" (${error.code ?? "error"}); allowing`)
      return false
    }
    return data === false
  } catch {
    console.warn(`[rate-limit] check threw for scope "${scope}"; allowing`)
    return false
  }
}
