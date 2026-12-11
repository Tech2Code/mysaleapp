import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { ADMIN_SESSION_MAX_AGE_MS } from "@/features/auth/account-schema"
import {
  AUTH_AREA_HEADER,
  AUTH_COOKIE_SECURE,
  REQUEST_PATH_HEADER,
  authAreaForPath,
  authCookieOptions,
  isSupabaseConfigured,
  supabaseConfig,
} from "./config"

// Best practice: set a dedicated COOKIE_SECRET. The other secrets below are only a deterministic fallback (so every
// serverless copy signs the same way) and rotating any of them would invalidate PIN-unlock / reset cookies.
if (process.env.NODE_ENV === "production" && !process.env.COOKIE_SECRET) {
  console.warn("[proxy] COOKIE_SECRET is not set; signed cookies reuse another secret. Set a dedicated COOKIE_SECRET.")
}

const PROD_FALLBACK_SECRET =
  process.env.NODE_ENV === "production" &&
  !process.env.COOKIE_SECRET &&
  !process.env.RATE_LIMIT_SALT &&
  !process.env.CRON_SECRET &&
  !process.env.SUPABASE_SERVICE_ROLE_KEY
    ? (() => {
        console.warn("[proxy] Set COOKIE_SECRET or RATE_LIMIT_SALT in production.")
        return randomBytes(32).toString("hex")
      })()
    : "bixibay-local-dev-cookie-secret"

function getCookieSecret(): string {
  return (
    process.env.COOKIE_SECRET ||
    process.env.RATE_LIMIT_SALT ||
    process.env.CRON_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    PROD_FALLBACK_SECRET
  )
}

function hmacHex(payload: string): string {
  return createHmac("sha256", getCookieSecret()).update(payload).digest("hex").slice(0, 32)
}

function safeSigEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"))
  } catch {
    return false
  }
}

export function signPasswordResetCookie(scope: "admin" | "customer", userId: string, nowMs = Date.now()): string {
  const ts = String(Math.floor(nowMs))
  const sig = hmacHex(`pw-reset:${scope}:${userId}:${ts}`)
  return `${ts}.${sig}`
}

export function hasValidPasswordResetCookie(
  cookieVal: string | undefined,
  scope: "admin" | "customer",
  userId: string,
  maxAgeMs = 15 * 60 * 1000
): boolean {
  if (!cookieVal || !userId) return false
  const parts = cookieVal.split(".")
  if (parts.length !== 2) return false
  const [tsStr, sig] = parts
  const ts = Number(tsStr)
  if (!Number.isFinite(ts) || ts <= 0) return false
  const age = Date.now() - ts
  if (age < -60_000 || age > maxAgeMs) return false
  const expected = hmacHex(`pw-reset:${scope}:${userId}:${tsStr}`)
  return safeSigEqual(sig, expected)
}

export function signAdminPinCookie(userId: string, value: "locked" | number | string): string {
  const raw = value === "locked" ? "locked" : String(Math.floor(Number(value)))
  const sig = hmacHex(`admin-pin:${userId}:${raw}`)
  return `${raw}.${sig}`
}

export function parseAdminPinCookie(
  cookieVal: string | undefined,
  userId: string,
  pinUpdatedAt?: string | null
): { valid: boolean; manualLock: boolean; unlockedAt: number } {
  if (!cookieVal || !userId) return { valid: false, manualLock: false, unlockedAt: 0 }
  const parts = cookieVal.split(".")
  if (parts.length !== 2) return { valid: false, manualLock: false, unlockedAt: 0 }
  const [raw, sig] = parts
  const expected = hmacHex(`admin-pin:${userId}:${raw}`)
  if (!safeSigEqual(sig, expected)) return { valid: false, manualLock: false, unlockedAt: 0 }
  if (raw === "locked") return { valid: true, manualLock: true, unlockedAt: 0 }
  const ts = Number(raw)
  if (!Number.isFinite(ts) || ts <= 0 || ts > Date.now() + 60_000) {
    return { valid: false, manualLock: false, unlockedAt: 0 }
  }
  const updatedMs = pinUpdatedAt ? Date.parse(pinUpdatedAt) : NaN
  if (!Number.isNaN(updatedMs) && ts + 5_000 < updatedMs) {
    return { valid: false, manualLock: false, unlockedAt: 0 }
  }
  return { valid: true, manualLock: false, unlockedAt: ts }
}

/**
 * Refreshes the Supabase auth cookie on every matched request so Server
 * Components always see a valid session. Also does a cheap, optimistic
 * redirect for protected areas — the real authorization check lives in
 * features/auth/guards.ts and in database RLS.
 */
export async function updateSession(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl

  // Tell server code which login session (admin vs customer cookie) this request uses. Always
  // overwritten here, so a client-sent header can never pick the session. /auth/callback has no
  // /admin prefix, so its `next` target (or the admin recovery cookie) decides.
  const callbackNext = pathname === "/auth/callback" ? searchParams.get("next") ?? "" : ""
  const area =
    authAreaForPath(pathname) === "admin" ||
    (pathname === "/auth/callback" &&
      (authAreaForPath(callbackNext.split("?")[0]) === "admin" ||
        (request.cookies.has("kk_recovery_intent_admin") && !request.cookies.has("kk_recovery_intent_customer"))))
      ? "admin"
      : "customer"
  request.headers.set(AUTH_AREA_HEADER, area)
  const cleanSearch = new URLSearchParams(search)
  cleanSearch.delete("_rsc")
  const cleanQuery = cleanSearch.toString()
  request.headers.set(REQUEST_PATH_HEADER, cleanQuery ? `${pathname}?${cleanQuery}` : pathname)
  const authCookies = authCookieOptions(area)

  // If Supabase falls back to the Site URL root (e.g. /?code=... or /?error=access_denied&error_code=otp_expired),
  // forward immediately to /auth/callback so the user lands on the proper UI with a clean URL.
  // Never intercept /order-placed?code=... or /track?code=... where `code` is an order code!
  const hasSessionOrAction =
    request.cookies.getAll().some((c) => c.name.startsWith("sb-") && !c.name.includes("-admin-auth-token")) || request.headers.has("next-action")
  if (pathname === "/" && request.method === "GET") {
    const hasAuthCallbackParams =
      searchParams.has("code") ||
      searchParams.has("token_hash") ||
      searchParams.has("error_code") ||
      (searchParams.has("error") && searchParams.has("error_description"))
    if (hasAuthCallbackParams) {
      const callbackUrl = request.nextUrl.clone()
      callbackUrl.pathname = "/auth/callback"
      return NextResponse.redirect(callbackUrl)
    }
    if (!hasSessionOrAction) return NextResponse.next({ request })
  } else if (pathname === "/" && !hasSessionOrAction) {
    return NextResponse.next({ request })
  }

  let response = NextResponse.next({ request })
  if (!isSupabaseConfigured) return response
  let authCacheHeaders: Record<string, string> = {}
  // A redirect keeps the refreshed session cookies AND the no-store headers set above.
  const redirectKeepingSession = (url: URL) => {
    const redirectResponse = NextResponse.redirect(url)
    for (const cookie of response.cookies.getAll()) redirectResponse.cookies.set(cookie)
    for (const [name, value] of Object.entries(authCacheHeaders)) redirectResponse.headers.set(name, value)
    return redirectResponse
  }

  // Only requests that can read or change the session pay for the Supabase Auth round trip (getUser below): Server
  // Actions, non-GET requests, /admin, /account, /checkout, /login and /auth. Public storefront pages never read the
  // user on the server (the logged-in state lives in the client store), and the browser client refreshes its own token.
  const isGetLike = request.method === "GET" || request.method === "HEAD"
  const touchesSession =
    !isGetLike ||
    request.headers.has("next-action") ||
    ["/admin", "/account", "/auth"].some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    pathname === "/checkout" ||
    pathname === "/login"
  if (!touchesSession) return response

  const supabase = createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    ...(authCookies ? { cookieOptions: authCookies } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, { ...options, secure: AUTH_COOKIE_SECURE || options?.secure })
        }
        // A response that carries a (refreshed) session must never be cached by a CDN or proxy: the library hands us
        // the no-store headers for exactly that, otherwise one user's session token could be served to another.
        authCacheHeaders = headers
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
      },
    },
  })

  // Do not put code between createServerClient and getUser(): it refreshes the token.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Never redirect POST / Server Action requests from proxy: returning a 307 redirect
  // to a Next-Action fetch causes Next.js's action response parser to throw
  // "An unexpected response was received from the server." Server Actions enforce
  // auth themselves via features/auth/guards.ts.
  if (
    (request.method !== "GET" && request.method !== "HEAD") ||
    request.headers.has("next-action")
  ) {
    return response
  }

  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/")
  const isAdminPublic =
    pathname === "/admin/login" ||
    pathname.startsWith("/admin/login/") ||
    pathname === "/admin/forgot-password" ||
    pathname.startsWith("/admin/forgot-password/") ||
    pathname === "/admin/reset-password" ||
    pathname.startsWith("/admin/reset-password/")
  const isAccount = pathname === "/account" || pathname.startsWith("/account/")
  const needsLogin = (isAdmin && !isAdminPublic) || isAccount

  if (user && isAdmin && !isAdminPublic) {
    if (hasValidPasswordResetCookie(request.cookies.get("kk_pw_reset")?.value, "admin", user.id)) {
      const url = request.nextUrl.clone()
      url.pathname = "/admin/reset-password"
      url.search = ""
      const redirectResponse = redirectKeepingSession(url)
      return redirectResponse
    }
    const signedInAt = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN
    if (!Number.isNaN(signedInAt) && Date.now() - signedInAt >= ADMIN_SESSION_MAX_AGE_MS) {
      await supabase.auth.signOut({ scope: "local" })
      const url = request.nextUrl.clone()
      url.pathname = "/admin/login"
      url.search = "?reason=session-expired"
      const redirectResponse = redirectKeepingSession(url)
      redirectResponse.cookies.delete("kk_admin_pin_at")
      return redirectResponse
    }
  }

  if (user && isAccount) {
    if (hasValidPasswordResetCookie(request.cookies.get("kk_cust_pw_reset")?.value, "customer", user.id)) {
      const url = request.nextUrl.clone()
      url.pathname = "/login"
      url.search = "?mode=reset-password"
      const redirectResponse = redirectKeepingSession(url)
      return redirectResponse
    }
  }

  if (!user && needsLogin) {
    const url = request.nextUrl.clone()
    url.pathname = isAdmin ? "/admin/login" : "/login"
    const fullTarget = `${pathname}${search}`
    const isDefaultLanding = isAdmin && fullTarget === "/admin"
    if (!isDefaultLanding) {
      url.search = `?next=${encodeURIComponent(fullTarget)}`
    } else {
      url.search = ""
    }
    const redirectResponse = redirectKeepingSession(url)
    return redirectResponse
  }

  return response
}
