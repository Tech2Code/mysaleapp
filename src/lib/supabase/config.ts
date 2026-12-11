const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""

/**
 * The app runs in "demo mode" (built-in sample products, no orders/login)
 * until these two env vars are set. See README → Setup.
 */
export const isSupabaseConfigured = Boolean(
  url && anonKey && !url.includes("your-project")
)

if (typeof window === "undefined" && process.env.NODE_ENV === "production" && !isSupabaseConfigured) {
  console.warn("[supabase] NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are missing in production; falling back to demo data.")
}

export const AUTH_COOKIE_SECURE = process.env.NODE_ENV === "production"

export const supabaseConfig = { url, anonKey } as const

const supabaseHost = (() => {
  try {
    return url ? new URL(url).hostname : null
  } catch {
    return null
  }
})()

/**
 * Admin and customers keep SEPARATE login sessions (separate cookies) so signing in as a customer
 * in the same browser never signs the admin out, and vice versa. Customers keep Supabase's default
 * cookie name (existing logins survive); the admin panel uses `sb-<ref>-admin-auth-token`.
 */
export type AuthArea = "admin" | "customer"

/** Request header set by proxy.ts so server code knows which session cookie to use. */
export const AUTH_AREA_HEADER = "x-kk-area"

/** Request header set by proxy.ts with the requested path + query (used to return to the same admin screen after a PIN unlock). */
export const REQUEST_PATH_HEADER = "x-kk-path"

export function authAreaForPath(pathname: string): AuthArea {
  return pathname === "/admin" || pathname.startsWith("/admin/") ? "admin" : "customer"
}

export function parseAuthArea(raw: string | null | undefined): AuthArea {
  return raw === "admin" ? "admin" : "customer"
}

/** Preserves Supabase's default cookie name for customers while enforcing `secure` in production for both areas. */
export function authCookieOptions(area: AuthArea): { name?: string; secure: boolean } {
  if (area !== "admin") return { secure: AUTH_COOKIE_SECURE }
  const ref = supabaseHost?.split(".")[0] || "local"
  return { name: `sb-${ref}-admin-auth-token`, secure: AUTH_COOKIE_SECURE }
}

/**
 * Only return avatar URLs whose host/path match next.config.ts `images.remotePatterns`,
 * so an unexpected or tampered `user_metadata.avatar_url` never crashes `<Image>` at render time.
 */
export function safeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== "https:") return null
    if (parsed.hostname === "lh3.googleusercontent.com") return parsed.toString()
    if (supabaseHost && parsed.hostname === supabaseHost && parsed.pathname.startsWith("/storage/v1/object/public/")) {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

/**
 * Strips the trailing ` (Admin)` badge that migration 0048 adds to `auth.users` metadata
 * for the Supabase Dashboard "Display name" column, so app UI forms and menus always show
 * the person's clean name.
 */
export function cleanMetaName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const cleaned = raw.replace(/\s*\(Admin\)\s*$/i, "").trim()
  if (!cleaned || cleaned.toLowerCase() === "admin") return undefined
  return cleaned
}
