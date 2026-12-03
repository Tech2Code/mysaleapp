import "server-only"
import { cache } from "react"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import type { User } from "@supabase/supabase-js"
import { REQUEST_PATH_HEADER, isSupabaseConfigured } from "@/lib/supabase/config"
import {
  hasValidPasswordResetCookie,
  parseAdminPinCookie,
  signAdminPinCookie,
  signPasswordResetCookie,
} from "@/lib/supabase/proxy"
import { getServerSupabase } from "@/lib/supabase/server"
import {
  ADMIN_PIN_WINDOW_MS,
  ADMIN_SESSION_MAX_AGE_MS,
  safeAdminReturnPath,
  type AdminPinMode,
  type AdminPinStatus,
} from "./account-schema"

export {
  hasValidPasswordResetCookie,
  parseAdminPinCookie,
  signAdminPinCookie,
  signPasswordResetCookie,
}

/**
 * Data Access Layer for auth. Every protected page AND every Server Action
 * calls one of these — the proxy redirect is only an optimistic UX shortcut.
 */

// cache() de-duplicates within ONE request (layout + page + queries each call these), so the
// admin panel pays for one auth round trip instead of one per component.
export const getCurrentUser = cache(async (): Promise<User | null> => {
  if (!isSupabaseConfigured) return null
  const supabase = await getServerSupabase()
  const { data } = await supabase.auth.getUser()
  return data.user
})

export async function assertActiveCustomer(): Promise<
  { ok: true; user: User } | { ok: false; error: string }
> {
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()])
  if (!user) return { ok: false, error: "Not signed in" }
  if (hasValidPasswordResetCookie(cookieStore.get("kk_cust_pw_reset")?.value, "customer", user.id)) {
    return { ok: false, error: "Please finish setting your new password first." }
  }
  const supabase = await getServerSupabase()
  const { data: profile } = await supabase
    .from("profiles")
    .select("deactivated_at")
    .eq("id", user.id)
    .maybeSingle<{ deactivated_at: string | null }>()
  if (profile?.deactivated_at) {
    await supabase.auth.signOut()
    return { ok: false, error: "Your account is deactivated. Please sign in again to restore it." }
  }
  return { ok: true, user }
}

export async function requireUser(nextPath = "/account/orders"): Promise<User> {
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()])
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`)
  if (hasValidPasswordResetCookie(cookieStore.get("kk_cust_pw_reset")?.value, "customer", user.id)) {
    redirect("/login?mode=reset-password")
  }
  const supabase = await getServerSupabase()
  const { data: profile } = await supabase
    .from("profiles")
    .select("deactivated_at")
    .eq("id", user.id)
    .maybeSingle<{ deactivated_at: string | null }>()
  if (profile?.deactivated_at) {
    await supabase.auth.signOut()
    redirect("/login")
  }
  return user
}

export const isAdminUser = cache(async (): Promise<boolean> => {
  if (!isSupabaseConfigured) return false
  const supabase = await getServerSupabase()
  const { data, error } = await supabase.rpc("is_admin")
  return !error && data === true
})

type RpcPinState = {
  mode?: string
  hasPin?: boolean
  updatedAt?: string | null
  lockedUntil?: string | null
}

/** Reads the signed-in admin's 4-digit PIN configuration and 12-hour unlock timestamp. */
export async function getAdminPinStatus(): Promise<AdminPinStatus> {
  const fallback: AdminPinStatus = {
    mode: "unset",
    hasPin: false,
    updatedAt: null,
    lockedUntil: null,
    unlockedAt: 0,
    manualLock: false,
  }
  if (!isSupabaseConfigured) return fallback
  const user = await getCurrentUser()
  if (!user) return fallback

  const [cookieStore, supabase] = await Promise.all([cookies(), getServerSupabase()])
  const { data } = await supabase.rpc("get_admin_pin_state")
  const raw = (data ?? {}) as RpcPinState
  const mode: AdminPinMode =
    raw.mode === "enabled" || raw.mode === "disabled" ? raw.mode : "unset"

  const hasPin = Boolean(raw.hasPin) && mode === "enabled"
  const cookieVal = cookieStore.get("kk_admin_pin_at")?.value
  const parsedCookie = parseAdminPinCookie(cookieVal, user.id, raw.updatedAt)
  const manualLock = hasPin && parsedCookie.valid && parsedCookie.manualLock
  const signedInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0
  const validSignInMs = Number.isFinite(signedInMs) && signedInMs > 0 ? signedInMs : 0

  // When a 4-digit PIN is enabled, only a valid HMAC-signed unlock cookie unlocks the session
  // (preventing DevTools cookie deletion or timestamp editing from bypassing the PIN lock).
  const unlockedAt = manualLock
    ? 0
    : hasPin
      ? parsedCookie.valid
        ? parsedCookie.unlockedAt
        : 0
      : parsedCookie.valid && parsedCookie.unlockedAt > 0
        ? Math.max(parsedCookie.unlockedAt, validSignInMs)
        : validSignInMs

  return {
    mode,
    hasPin,
    updatedAt: raw.updatedAt ?? null,
    lockedUntil: raw.lockedUntil ?? null,
    unlockedAt,
    manualLock,
  }
}

function isAdminSessionExpired(user: User): boolean {
  const signedInAt = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN
  return !Number.isNaN(signedInAt) && Date.now() - signedInAt >= ADMIN_SESSION_MAX_AGE_MS
}

export function hasRecentPasswordRecovery(user: User, windowMs = 60 * 60 * 1000): boolean {
  const recoverySentMs = user.recovery_sent_at ? Date.parse(user.recovery_sent_at) : NaN
  return !Number.isNaN(recoverySentMs) && Date.now() - recoverySentMs < windowMs
}

export async function isAdminPinLocked(): Promise<boolean> {
  const pin = await getAdminPinStatus()
  if (pin.mode !== "enabled" || !pin.hasPin) return false
  if (pin.manualLock) return true
  return !pin.unlockedAt || Date.now() - pin.unlockedAt >= ADMIN_PIN_WINDOW_MS
}

export async function requireAdmin(options?: { allowWhenPinLocked?: boolean }): Promise<User> {
  const [user, admin, cookieStore] = await Promise.all([getCurrentUser(), isAdminUser(), cookies()])
  if (!user || !admin) redirect("/admin/login")
  if (hasValidPasswordResetCookie(cookieStore.get("kk_pw_reset")?.value, "admin", user.id)) {
    redirect("/admin/reset-password")
  }
  if (isAdminSessionExpired(user)) {
    const supabase = await getServerSupabase()
    await supabase.auth.signOut()
    try {
      cookieStore.delete("kk_admin_pin_at")
    } catch {
      // Server Components cannot mutate cookies directly; proxy/signOut handles cookie cleanup.
    }
    redirect("/admin/login?reason=session-expired")
  }
  if (!options?.allowWhenPinLocked && (await isAdminPinLocked())) {
    // Back to the lock prompt, remembering the screen so the unlock returns right here.
    const requested = (await headers()).get(REQUEST_PATH_HEADER)
    const back = safeAdminReturnPath(requested)
    redirect(back ? `/admin?return=${encodeURIComponent(back)}` : "/admin")
  }
  return user
}

/** For Server Actions: returns an error result instead of redirecting. */
export async function assertAdmin(options?: {
  allowWhenPinLocked?: boolean
}): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  const [user, admin, cookieStore] = await Promise.all([getCurrentUser(), isAdminUser(), cookies()])
  if (!user || !admin) return { ok: false, error: "Not authorised" }
  if (hasValidPasswordResetCookie(cookieStore.get("kk_pw_reset")?.value, "admin", user.id)) {
    return { ok: false, error: "Please finish setting your new password first." }
  }
  if (isAdminSessionExpired(user)) {
    const supabase = await getServerSupabase()
    await supabase.auth.signOut()
    cookieStore.delete("kk_admin_pin_at")
    return { ok: false, error: "Your 7-day admin session has expired. Please sign in again." }
  }
  if (!options?.allowWhenPinLocked && (await isAdminPinLocked())) {
    return { ok: false, error: "Admin screen is locked. Enter your 4-digit PIN to continue." }
  }
  return { ok: true, user }
}
