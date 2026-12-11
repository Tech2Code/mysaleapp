import { siteConfig } from "@/config/site"
import { RATE_LIMIT_MESSAGE, limited } from "@/features/security/rate-limit"
import { fail } from "@/lib/action-result"
import { runInBackground } from "@/lib/background"
import { buildPasswordChangedEmail, buildPasswordResetEmail } from "@/features/email/templates"
import { generateResetToken, getServerRpcSecret, hashResetToken } from "@/features/email/crypto"
import { resolveMailerPayload, sendEmailWithGmailSmtp, type EncryptedMailerPayload } from "@/features/email/mailer"
import { getStoreSettings } from "@/features/settings/queries"
import type { getServerSupabase } from "@/lib/supabase/server"

type CreateResetTokenRpc = {
  smtpEnabled?: boolean
  found?: boolean
  email?: string
  recipientName?: string | null
  mailer?: EncryptedMailerPayload | null
}

const RESET_TTL_MINUTES = 30

/**
 * Gmail SMTP one-time-token half of "forgot password", shared by the customer and admin flows.
 * Returns true when SMTP is enabled: the request is then fully handled and the caller must answer "ok" the same way
 * for every outcome (unknown email, misconfigured mailer, send failure), so the reply can never reveal whether an
 * address has an account. Returns false when SMTP is disabled and the caller should use Supabase Auth instead.
 */
export async function trySendResetEmailViaSmtp(
  supabase: Awaited<ReturnType<typeof getServerSupabase>>,
  opts: { scope: "customer" | "admin"; email: string; resetUrl: (rawToken: string) => string }
): Promise<boolean> {
  const rawToken = generateResetToken()
  const { data, error } = await supabase.rpc("create_password_reset_token", {
    p_email: opts.email,
    p_scope: opts.scope,
    p_token_hash: hashResetToken(rawToken),
    p_server_secret: getServerRpcSecret(),
    p_ttl_minutes: RESET_TTL_MINUTES,
  })
  const res = (!error && data ? data : null) as CreateResetTokenRpc | null
  if (!res?.smtpEnabled) return false
  if (!res.found || !res.email) return true

  const smtp = resolveMailerPayload(res.mailer)
  if (!smtp) {
    console.error(`[${opts.scope}-reset] mailer payload is invalid; check Admin → Settings → Gmail SMTP`)
    return true
  }
  const shop = await getStoreSettings()
  const doc = buildPasswordResetEmail({
    shopName: shop.shopName,
    recipientName: res.recipientName,
    resetUrl: opts.resetUrl(rawToken),
    scope: opts.scope,
    expiresMinutes: RESET_TTL_MINUTES,
  })
  const recipientEmail = res.email
  await runInBackground(async () => {
    const sent = await sendEmailWithGmailSmtp(
      { ...smtp, senderName: smtp.senderName || shop.shopName, replyTo: smtp.replyTo || shop.email || smtp.gmailUser },
      { to: recipientEmail, subject: doc.subject, html: doc.html, text: doc.text }
    )
    if (!sent.ok) console.error(`[${opts.scope}-reset] reset email could not be sent; check the Gmail App Password`)
  })
  return true
}

type ConsumeResetTokenRpc = {
  ok?: boolean
  code?: string
  email?: string
  recipientName?: string | null
  reactivated?: boolean
  mailer?: EncryptedMailerPayload | null
}

export const SAME_PASSWORD_MESSAGE = "Use a new password, not your current one."
const sameOrExpired = (res: ConsumeResetTokenRpc | null) =>
  res?.code === "same_password"
    ? fail(SAME_PASSWORD_MESSAGE, { next: [SAME_PASSWORD_MESSAGE] })
    : res?.code === "not_admin"
      ? fail("Not authorised")
      : fail("This reset link has expired. Please request a new one.")

/**
 * Step 2 of the Gmail SMTP flow, shared by customer and admin: rate-limits per token, consumes the one-time token
 * (the RPC sets the password and revokes every session) and signs the user in with the new password.
 */
export async function consumeResetTokenAndSignIn(
  supabase: Awaited<ReturnType<typeof getServerSupabase>>,
  opts: { scope: "customer" | "admin"; token: string; newPassword: string; signInFailedMessage: string }
) {
  const tokenHash = hashResetToken(opts.token)
  const limitKey = `${opts.scope === "admin" ? "consume-admin" : "consume"}:${tokenHash.slice(0, 16)}`
  if (await limited("password-reset", limitKey)) return { ok: false as const, result: fail(RATE_LIMIT_MESSAGE) }
  const { data, error } = await supabase.rpc("consume_password_reset_token", {
    p_token_hash: tokenHash,
    p_scope: opts.scope,
    p_new_password: opts.newPassword,
    p_server_secret: getServerRpcSecret(),
  })
  const res = (!error && data ? data : null) as ConsumeResetTokenRpc | null
  if (!res?.ok || !res.email) return { ok: false as const, result: sameOrExpired(res) }

  const signIn = await supabase.auth.signInWithPassword({ email: res.email, password: opts.newPassword })
  if (signIn.error || !signIn.data.user) return { ok: false as const, result: fail(opts.signInFailedMessage) }
  return {
    ok: true as const,
    user: signIn.data.user,
    email: res.email,
    recipientName: res.recipientName ?? null,
    mailer: res.mailer ?? null,
    reactivated: Boolean(res.reactivated),
  }
}

/** Best-effort "your password was changed" mail; the password is already changed, so a failure here is never shown. */
export async function sendPasswordChangedMail(opts: {
  mailer: EncryptedMailerPayload | null
  to: string
  recipientName: string | null | undefined
  scope: "customer" | "admin"
  loginUrl: (origin: string) => string
  origin: () => Promise<string | null | undefined>
}): Promise<void> {
  const smtp = resolveMailerPayload(opts.mailer)
  if (!smtp) return
  const [shop, origin] = await Promise.all([getStoreSettings().catch(() => null), opts.origin().catch(() => null)])
  if (!shop) return
  const doc = buildPasswordChangedEmail({
    shopName: shop.shopName,
    recipientName: opts.recipientName,
    scope: opts.scope,
    loginUrl: opts.loginUrl(origin ?? siteConfig.url),
  })
  await runInBackground(async () => {
    await sendEmailWithGmailSmtp(
      { ...smtp, senderName: smtp.senderName || shop.shopName, replyTo: smtp.replyTo || shop.email || smtp.gmailUser },
      { to: opts.to, subject: doc.subject, html: doc.html, text: doc.text }
    )
  })
}

/** Legacy recovery-session flow: sets the password, mapping Supabase's "same password" answers to one message. Returns a failure result or null. */
export async function setPasswordForRecoverySession(
  supabase: Awaited<ReturnType<typeof getServerSupabase>>,
  attrs: { password: string; data?: Record<string, unknown> }
) {
  const { error } = await supabase.auth.updateUser(attrs)
  if (!error) return null
  const msg = error.message.toLowerCase()
  if (msg.includes("different") || msg.includes("same") || error.code === "same_password") {
    return fail(SAME_PASSWORD_MESSAGE, { next: [SAME_PASSWORD_MESSAGE] })
  }
  return fail("Could not set the new password. Please request a new reset link.")
}
