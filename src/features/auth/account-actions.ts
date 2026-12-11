"use server"

// Admin account: login email, password change and reset. The customer's profile lives in features/account.

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { z } from "zod"
import {
  assertAdmin,
  getCurrentUser,
  hasValidPasswordResetCookie,
  isAdminUser,
  signAdminPinCookie,
} from "@/features/auth/guards"
import { siteConfig } from "@/config/site"
import { getServerRpcSecret } from "@/features/email/crypto"
import { consumeResetTokenAndSignIn, sendPasswordChangedMail, setPasswordForRecoverySession, trySendResetEmailViaSmtp } from "@/features/email/reset-mail"
import { saveProfileFields } from "@/features/account/profile-row"
import { fail, type ActionResult } from "@/lib/action-result"
import { runInBackground } from "@/lib/background"
import { RATE_LIMIT_MESSAGE, limited } from "@/features/security/rate-limit"
import { isSupabaseConfigured } from "@/lib/supabase/config"
import { getServerSupabase } from "@/lib/supabase/server"
import {
  changePasswordSchema,
  changePinSchema,
  changeEmailSchema,
  emailSchema,
  profileSchema,
  resetSchema,
  setPinSchema,
  unlockPinWithPasswordSchema,
  verifyPinSchema,
  type AdminPinMode,
} from "./account-schema"

/**
 * Admin account management: profile, email, password, and the "forgot password" flow.
 * Emails (confirmation / reset link) are sent by Supabase Auth; see README → "Admin account emails".
 */

/**
 * Base URL for links inside auth emails. In production this is the configured site URL, never a
 * request header, so a forged Origin/Host can't point a reset link at another site. The request
 * Origin is only used as a fallback in local development; in production a missing
 * NEXT_PUBLIC_SITE_URL yields no redirect override (Supabase falls back to its own Site URL).
 */
async function trustedOrigin(): Promise<string | undefined> {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(siteConfig.url)) return siteConfig.url
  if (process.env.NEXT_PUBLIC_SITE_URL) return siteConfig.url
  if (process.env.NODE_ENV === "production") return undefined
  return (await headers()).get("origin") ?? undefined
}

export async function updateAdminProfile(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)
  // Patch: the form sends only the fields that changed; absent keys are never written.
  const parsed = profileSchema.partial().safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)

  const supabase = await getServerSupabase()
  const error = await saveProfileFields(supabase, auth.user.id, {
    ...(parsed.data.name !== undefined ? { full_name: parsed.data.name } : {}),
    ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone ?? null } : {}),
  })
  if (error) return fail("Could not save your details. Please try again.")
  revalidatePath("/admin", "layout")
  revalidatePath("/", "layout")
  return { ok: true }
}

/** Supabase emails a confirmation link to the NEW address; the login email changes once it is clicked. */
export async function requestAdminEmailChange(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)
  const parsed = changeEmailSchema.safeParse(input)
  if (!parsed.success) return fail("Enter a valid email address and your current password.", z.flattenError(parsed.error).fieldErrors)
  if (parsed.data.email.toLowerCase() === auth.user.email?.toLowerCase()) return fail("That is already your email address.")
  if (!auth.user.email) return fail("This account has no email to verify with.")
  if (await limited("password-reset", auth.user.id)) return fail(RATE_LIMIT_MESSAGE)
  if (await limited("login", auth.user.email)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  // A borrowed, unlocked laptop must not be able to point the account at someone else's inbox.
  const check = await supabase.auth.signInWithPassword({ email: auth.user.email, password: parsed.data.current })
  if (check.error) return fail("Your current password is incorrect.", { current: ["Incorrect password"] })
  const origin = await trustedOrigin()
  const { error } = await supabase.auth.updateUser(
    { email: parsed.data.email },
    origin ? { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent("/admin/account?email_changed=1")}` } : undefined
  )
  if (error) {
    const msg = error.message.toLowerCase()
    const code = error.code ?? ""
    if (msg.includes("already") || msg.includes("registered") || code === "email_exists") {
      return fail("That email is already used by another account.", {
        email: ["That email is already used by another account."],
      })
    }
    if (
      msg.includes("rate limit") ||
      msg.includes("once every") ||
      msg.includes("security purposes") ||
      code === "over_email_send_rate_limit" ||
      code === "over_request_rate_limit"
    ) {
      return fail(
        "Email limit reached on Supabase's free mail sender (or 60-second cooldown). Please wait a few minutes before changing your email again."
      )
    }
    if (code === "email_address_invalid" || (msg.includes("invalid") && msg.includes("email"))) {
      return fail("Please enter a valid, real email address (test domains like @example.com are blocked by Supabase).", {
        email: ["Enter a valid, deliverable email address."],
      })
    }
    if (code === "email_address_not_authorized" || msg.includes("not authorized")) {
      return fail(
        "This email address isn't authorised on Supabase's default mail sender yet. Configure Custom SMTP in Supabase → Authentication → Emails, or use an authorised email."
      )
    }
    if (msg.includes("error sending") || msg.includes("smtp") || code === "unexpected_failure") {
      return fail(
        "Supabase could not send the confirmation email (free mail sender quota or SMTP issue). Please try again later."
      )
    }
    return fail("Could not change the email. Please try again.")
  }
  return { ok: true }
}

/** Re-checks the current password first, so a borrowed, unlocked laptop can't be used to take over the account. */
export async function changeAdminPassword(
  input: unknown
): Promise<ActionResult<{ unlockedAt: number }>> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)
  const parsed = changePasswordSchema.safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  if (!auth.user.email) return fail("This account has no email to verify with.")
  if (await limited("login", auth.user.email)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  const check = await supabase.auth.signInWithPassword({ email: auth.user.email, password: parsed.data.current })
  if (check.error) return fail("Your current password is incorrect.", { current: ["Incorrect password"] })

  const { error } = await supabase.auth.updateUser({ password: parsed.data.next })
  if (error) {
    const msg = error.message.toLowerCase()
    if (msg.includes("different") || msg.includes("same") || error.code === "same_password") {
      return fail("Use a new password, not your current one.", {
        next: ["Use a new password, not your current one"],
      })
    }
    return fail("Could not change the password. Please try again.")
  }
  await supabase.rpc("clear_admin_pin_lock")
  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

const adminResetWithTokenSchema = resetSchema.safeExtend({
  token: z.string().trim().min(32).max(128).optional(),
})

/** Public: sends a reset link only if the email belongs to an admin. Always answers the same so it can't be used to enumerate admin emails. */
export async function requestPasswordReset(input: unknown): Promise<ActionResult> {
  if (!isSupabaseConfigured) return fail("Connect Supabase first (see README).")
  const parsed = emailSchema.safeParse(input)
  if (!parsed.success) return fail("Enter a valid email address.", z.flattenError(parsed.error).fieldErrors)

  // Per IP + email, so the endpoint can't be used to flood someone's inbox with reset mails.
  if (await limited("password-reset", parsed.data.email)) return fail(RATE_LIMIT_MESSAGE)

  const [origin, cookieStore, supabase] = await Promise.all([
    trustedOrigin(),
    cookies(),
    getServerSupabase(),
  ])
  const baseUrl = origin ?? siteConfig.url

  // Gmail SMTP one-time token flow first (active when Admin → Settings → Gmail SMTP is enabled)
  const resetUrl = (token: string) => `${baseUrl}/admin/reset-password?token=${encodeURIComponent(token)}`
  if (await trySendResetEmailViaSmtp(supabase, { scope: "admin", email: parsed.data.email, resetUrl })) return { ok: true }

  // Fallback: Supabase Auth recovery email when Gmail SMTP is disabled
  cookieStore.set("kk_recovery_intent_admin", "admin", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 3600,
    path: "/",
  })

  // Only send the admin recovery email if this address actually belongs to an admin account (fail closed on RPC error).
  const { data: isAdminEmail, error: isAdminErr } = await supabase.rpc("is_admin_email", {
    p_email: parsed.data.email,
    p_server_secret: getServerRpcSecret(),
  })
  if (isAdminErr || isAdminEmail !== true) {
    return { ok: true }
  }

  const redirectTo = origin ? `${origin}/auth/callback?flow=recovery&next=${encodeURIComponent("/admin/reset-password")}` : undefined
  await runInBackground(async () => {
    await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo })
  })
  return { ok: true }
}

/** Step 2 of "forgot password": sets the new admin password via one-time token (Gmail SMTP) or verified recovery session. */
export async function resetAdminPassword(
  input: unknown
): Promise<ActionResult<{ unlockedAt: number }>> {
  const parsed = adminResetWithTokenSchema.safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)

  const [cookieStore, supabase] = await Promise.all([cookies(), getServerSupabase()])

  // Gmail SMTP one-time token flow
  if (parsed.data.token) {
    const consumed = await consumeResetTokenAndSignIn(supabase, {
      scope: "admin",
      token: parsed.data.token,
      newPassword: parsed.data.next,
      signInFailedMessage: "Password updated, but automatic sign-in failed. Please sign in at /admin/login.",
    })
    if (!consumed.ok) return consumed.result
    await sendPasswordChangedMail({
      mailer: consumed.mailer,
      to: consumed.email,
      recipientName: consumed.recipientName,
      scope: "admin",
      loginUrl: (origin) => `${origin}/admin/login`,
      origin: trustedOrigin,
    })

    cookieStore.delete("kk_pw_reset")
    cookieStore.delete("kk_recovery_intent_admin")
    const now = Date.now()
    await stampAdminPinUnlock(consumed.user.id, now)
    revalidatePath("/admin", "layout")
    revalidatePath("/", "layout")
    return { ok: true, data: { unlockedAt: now } }
  }

  // Legacy Supabase Auth recovery cookie flow
  const [user, admin] = await Promise.all([getCurrentUser(), isAdminUser()])
  if (!user) return fail("This reset link has expired. Please request a new one.")
  if (!admin) return fail("Not authorised")
  if (await limited("password-reset", `legacy-admin:${user.id}`)) return fail(RATE_LIMIT_MESSAGE)
  if (!hasValidPasswordResetCookie(cookieStore.get("kk_pw_reset")?.value, "admin", user.id)) {
    return fail("This reset link has expired. Please request a new one.")
  }

  const updateFailure = await setPasswordForRecoverySession(supabase, { password: parsed.data.next })
  if (updateFailure) return updateFailure
  if (user.email) {
    await supabase.auth.signInWithPassword({ email: user.email, password: parsed.data.next })
  }
  // The token flows revoke every session inside consume_password_reset_token; this legacy flow must end the others too.
  await supabase.auth.signOut({ scope: "others" })
  await supabase.rpc("clear_admin_pin_lock")
  cookieStore.delete("kk_pw_reset")
  cookieStore.delete("kk_recovery_intent_admin")
  const now = Date.now()
  await stampAdminPinUnlock(user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

const PIN_COOKIE_NAME = "kk_admin_pin_at"
const PIN_COOKIE_MAX_AGE = 7 * 24 * 60 * 60

async function stampAdminPinUnlock(userId: string, value: "locked" | number = Date.now()) {
  const cookieStore = await cookies()
  cookieStore.set(PIN_COOKIE_NAME, signAdminPinCookie(userId, value), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: PIN_COOKIE_MAX_AGE,
    path: "/",
  })
}

type RpcPinState = {
  mode?: string
  hasPin?: boolean
}

/** Sets a new 4-digit PIN (when none was set or when re-enabling PIN lock). */
export async function setAdminPin(input: unknown): Promise<ActionResult<{ unlockedAt: number }>> {
  const auth = await assertAdmin({ allowWhenPinLocked: true })
  if (!auth.ok) return fail(auth.error)
  const parsed = setPinSchema.safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  if (await limited("login", auth.user.id)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  const { data: stateData } = await supabase.rpc("get_admin_pin_state")
  const state = (stateData ?? {}) as RpcPinState
  if (state.mode === "enabled" && state.hasPin) {
    return fail("A PIN is already set. Enter your current PIN or account password to change it.")
  }

  const { error } = await supabase.rpc("set_admin_pin", { p_pin: parsed.data.pin })
  if (error) return fail("Could not save your PIN. Please try again.")

  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

/** Changes an existing 4-digit PIN (verifies either the current PIN or the account password first). */
export async function changeAdminPin(input: unknown): Promise<ActionResult<{ unlockedAt: number }>> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)
  const parsed = changePinSchema.safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  if (await limited("login", auth.user.id)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()

  if (parsed.data.authMethod === "pin") {
    const { data: verifyRes, error: verifyErr } = await supabase.rpc("verify_admin_pin", {
      p_pin: parsed.data.currentPin ?? "",
    })
    const resObj = (verifyRes ?? {}) as { ok?: boolean; error?: string }
    if (verifyErr || !resObj.ok) {
      return fail(resObj.error || "Current PIN is incorrect.", {
        currentPin: [resObj.error || "Incorrect PIN"],
      })
    }
  } else {
    if (!auth.user.email) return fail("This account has no email to verify with.")
    const check = await supabase.auth.signInWithPassword({
      email: auth.user.email,
      password: parsed.data.password ?? "",
    })
    if (check.error) {
      return fail("Your account password is incorrect.", {
        password: ["Incorrect password"],
      })
    }
  }

  const { error } = await supabase.rpc("set_admin_pin", {
    p_pin: parsed.data.next,
    p_current_pin: parsed.data.authMethod === "pin" ? (parsed.data.currentPin ?? null) : null,
  })
  if (error) return fail("Could not update your PIN. Please try again.")

  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

/**
 * Turns off / removes the 4-digit PIN ("Don't use PIN").
 * When called while a PIN is enabled, requires either the current PIN or the account password;
 * when called from the first-time 12h prompt (`mode === "unset"`), disables immediately.
 */
export async function disableAdminPin(input?: unknown): Promise<ActionResult<{ unlockedAt: number }>> {
  const auth = await assertAdmin({ allowWhenPinLocked: true })
  if (!auth.ok) return fail(auth.error)
  if (await limited("login", auth.user.id)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  const { data: stateData } = await supabase.rpc("get_admin_pin_state")
  const state = (stateData ?? {}) as RpcPinState

  let currentPinForRpc: string | null = null
  if (state.mode === "enabled" && state.hasPin) {
    const disablePinSchema = z.object({
      currentPin: z.string().trim().max(8).optional(),
      password: z.string().max(128).optional(),
    })
    const parsed = disablePinSchema.safeParse(input && typeof input === "object" ? input : {})
    if (!parsed.success) {
      return fail("Enter your current PIN or account password to turn off PIN lock.")
    }
    const pinCandidate = parsed.data.currentPin ?? ""
    const pwCandidate = parsed.data.password ?? ""
    if (pinCandidate) {
      if (!/^\d{4}$/.test(pinCandidate)) {
        return fail("Enter your 4-digit PIN.", { currentPin: ["Enter your 4-digit PIN"] })
      }
      const { data: verifyRes, error: verifyErr } = await supabase.rpc("verify_admin_pin", {
        p_pin: pinCandidate,
      })
      const resObj = (verifyRes ?? {}) as { ok?: boolean; error?: string }
      if (verifyErr || !resObj.ok) {
        return fail(resObj.error || "Current PIN is incorrect.", {
          currentPin: [resObj.error || "Incorrect PIN"],
        })
      }
      currentPinForRpc = pinCandidate
    } else if (pwCandidate) {
      if (!auth.user.email) return fail("This account has no email to verify with.")
      const check = await supabase.auth.signInWithPassword({
        email: auth.user.email,
        password: pwCandidate,
      })
      if (check.error) {
        return fail("Your account password is incorrect.", {
          password: ["Incorrect password"],
        })
      }
    } else {
      return fail("Enter your current PIN or account password to turn off PIN lock.")
    }
  }

  const { error } = await supabase.rpc("disable_admin_pin", {
    p_current_pin: currentPinForRpc,
  })
  if (error) return fail("Could not turn off PIN lock. Please try again.")

  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

/** Verifies the 4-digit PIN on the lock screen and starts a fresh 12-hour unlock window. */
export async function verifyAdminPin(
  input: unknown
): Promise<ActionResult<{ unlockedAt: number }>> {
  const auth = await assertAdmin({ allowWhenPinLocked: true })
  if (!auth.ok) return fail(auth.error)
  const parsed = verifyPinSchema.safeParse(input)
  if (!parsed.success) return fail("Enter your 4-digit PIN.")
  if (await limited("login", auth.user.id)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  const { data, error } = await supabase.rpc("verify_admin_pin", { p_pin: parsed.data.pin })
  if (error) return fail("Could not verify PIN. Please try again.")

  const res = (data ?? {}) as { ok?: boolean; error?: string }
  if (!res.ok) {
    return fail(res.error || "Incorrect PIN.")
  }

  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now } }
}

/** "Forgot PIN?": verifies the admin's account password to unlock, set a new PIN, or turn PIN off. */
export async function unlockAdminWithPassword(
  input: unknown
): Promise<ActionResult<{ unlockedAt: number; mode: AdminPinMode }>> {
  const auth = await assertAdmin({ allowWhenPinLocked: true })
  if (!auth.ok) return fail(auth.error)
  const parsed = unlockPinWithPasswordSchema.safeParse(input)
  if (!parsed.success) return fail("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  if (!auth.user.email) return fail("This account has no email to verify with.")
  if (await limited("login", auth.user.email)) return fail(RATE_LIMIT_MESSAGE)

  const supabase = await getServerSupabase()
  const check = await supabase.auth.signInWithPassword({
    email: auth.user.email,
    password: parsed.data.password,
  })
  if (check.error) {
    return fail("Incorrect account password.", { password: ["Incorrect password"] })
  }

  let nextMode: AdminPinMode = "enabled"
  if (parsed.data.action === "reset" && parsed.data.newPin) {
    const { error } = await supabase.rpc("set_admin_pin", { p_pin: parsed.data.newPin })
    if (error) return fail("Could not save new PIN. Please try again.")
    nextMode = "enabled"
  } else if (parsed.data.action === "disable") {
    const { error } = await supabase.rpc("disable_admin_pin")
    if (error) return fail("Could not turn off PIN lock. Please try again.")
    nextMode = "disabled"
  } else {
    await supabase.rpc("clear_admin_pin_lock")
  }

  const now = Date.now()
  await stampAdminPinUnlock(auth.user.id, now)
  revalidatePath("/admin", "layout")
  return { ok: true, data: { unlockedAt: now, mode: nextMode } }
}

/** Immediately locks the admin panel with the 4-digit PIN screen ("Lock now"). */
export async function lockAdminScreen(): Promise<ActionResult> {
  const auth = await assertAdmin({ allowWhenPinLocked: true })
  if (!auth.ok) return fail(auth.error)
  const supabase = await getServerSupabase()
  const { data: stateData } = await supabase.rpc("get_admin_pin_state")
  const state = (stateData ?? {}) as RpcPinState
  if (state.mode !== "enabled" || !state.hasPin) {
    return fail("Set a 4-digit PIN first before locking the screen.")
  }
  // No revalidatePath here: the client locks instantly (optimistic) and the page under the lock
  // screen must stay as it is, so the unlock returns to the very same screen.
  await stampAdminPinUnlock(auth.user.id, "locked")
  return { ok: true }
}
