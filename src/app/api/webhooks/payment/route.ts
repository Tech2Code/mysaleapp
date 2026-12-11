import { revalidatePath } from "next/cache"
import { connection } from "next/server"
import { getGatewayAdapter, getServiceRoleSupabase } from "@/features/orders/payment-gateway"
import { PAYMENT_GATEWAY_PROVIDERS, type PaymentGatewayProvider } from "@/features/orders/types"
import { runInBackground } from "@/lib/background"

const PERMANENT_PAYMENT_ERRORS = ["ORDER_NOT_FOUND", "ALREADY_PAID", "AMOUNT_MISMATCH", "DUPLICATE_REFERENCE", "INVALID_REFERENCE", "GATEWAY_MISMATCH"] as const
const MAX_BODY_BYTES = 262_144

/** Read the body but stop as soon as it passes the cap (a chunked request has no content-length to trust). */
async function readBodyCapped(request: Request): Promise<string | null> {
  if (!request.body) return ""
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

function resolveProvider(request: Request): PaymentGatewayProvider | null {
  const url = new URL(request.url)
  const q = url.searchParams.get("provider")?.trim().toLowerCase()
  if (q && (PAYMENT_GATEWAY_PROVIDERS as readonly string[]).includes(q)) {
    return q as PaymentGatewayProvider
  }
  if (request.headers.has("x-razorpay-signature")) return "razorpay"
  if (request.headers.has("x-webhook-signature")) return "cashfree"
  if (request.headers.has("stripe-signature")) return "stripe"
  return null
}

/**
 * Payment gateway webhook endpoint (`POST /api/webhooks/payment?provider=razorpay`).
 * Verifies the raw cryptographic signature and atomically confirms (or marks failed) the order
 * even if the customer closed their browser right after paying.
 */
export async function POST(request: Request) {
  await connection()

  const provider = resolveProvider(request)
  if (!provider) {
    return Response.json({ ok: false, error: "Unsupported payment provider" }, { status: 400 })
  }

  const serviceSupabase = getServiceRoleSupabase()
  if (!serviceSupabase) {
    console.error("[payment-webhook] service role key not configured")
    return Response.json({ ok: false, error: "Unavailable" }, { status: 503 })
  }

  // Every real gateway call is signed: refuse an unsigned one before reading any body.
  if (!request.headers.has("x-razorpay-signature") && !request.headers.has("x-webhook-signature") && !request.headers.has("stripe-signature")) {
    return Response.json({ ok: false, error: "Invalid webhook" }, { status: 401 })
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0")
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return Response.json({ ok: false, error: "Payload too large" }, { status: 413 })
  }

  const rawBody = await readBodyCapped(request)
  if (rawBody === null) {
    return Response.json({ ok: false, error: "Payload too large" }, { status: 413 })
  }
  const adapter = getGatewayAdapter(provider)
  const verified = await adapter.parseAndVerifyWebhook({ rawBody, headers: request.headers })
  if (!verified.ok) {
    // The detail (missing secret vs bad signature) stays in the log: callers must not learn the configuration.
    console.error(`[payment-webhook] rejected ${provider} webhook: ${verified.error}`)
    return Response.json({ ok: false, error: "Invalid webhook" }, { status: 401 })
  }

  if (verified.event === "paid") {
    const { error } = await serviceSupabase.rpc("confirm_gateway_payment", {
      p_code: verified.orderCode ?? "",
      p_gateway: provider,
      p_gateway_order_id: verified.gatewayOrderId,
      p_payment_reference: verified.paymentReference,
      p_amount: verified.amountInr,
      p_method: verified.method,
    })
    if (error) {
      // Permanent errors: the gateway re-sending the same payload can never fix them, so answer 200 (no retry storm)
      // but log loudly. They are money taken but not recorded (e.g. a second capture for an already paid order):
      // the owner must refund or reconcile by hand.
      const permanent = PERMANENT_PAYMENT_ERRORS.find((code) => error.message.includes(code))
      // Found by gateway order id only: record_gateway_session may not have written it yet, so let the gateway retry.
      if (permanent === "ORDER_NOT_FOUND" && !verified.orderCode) {
        console.error(`[payment-webhook] ORDER_NOT_FOUND by gateway order only (will be retried): gatewayOrder=${verified.gatewayOrderId} payment=${verified.paymentReference}`)
        return Response.json({ ok: false, error: "Could not record payment" }, { status: 500 })
      }
      if (permanent) {
        // Persist it so the admin sees "customer was charged but the order is not paid" (best effort, never blocks the 200).
        await runInBackground(async () => {
          const { error: logError } = await serviceSupabase.rpc("log_unreconciled_payment", {
            p_provider: provider,
            p_reason: permanent,
            p_order_code: verified.orderCode ?? null,
            p_gateway_order_id: verified.gatewayOrderId ?? null,
            p_payment_reference: verified.paymentReference,
            p_amount: verified.amountInr,
          })
          if (logError) console.error(`[payment-webhook] could not store unreconciled payment: ${logError.message}`)
        })
        console.error(`[payment-webhook] ${permanent}: order=${verified.orderCode ?? "?"} gatewayOrder=${verified.gatewayOrderId} payment=${verified.paymentReference} amount=${verified.amountInr}`)
        return Response.json({ ok: true, ignored: true })
      }
      console.error(`[payment-webhook] confirm_gateway_payment failed (will be retried): ${error.message}`)
      return Response.json({ ok: false, error: "Could not record payment" }, { status: 500 })
    }
    revalidatePath("/account", "layout")
    revalidatePath("/admin", "layout")
    revalidatePath("/track")
  } else if (verified.event === "failed") {
    const { error: failureError } = await serviceSupabase.rpc("record_gateway_failure", {
      p_code: verified.orderCode ?? "",
      p_gateway: provider,
      p_gateway_order_id: verified.gatewayOrderId ?? null,
      p_note: verified.reason ?? null,
    })
    if (failureError) {
      console.error(`[payment-webhook] record_gateway_failure failed (will be retried): ${failureError.message}`)
      return Response.json({ ok: false, error: "Could not record failure" }, { status: 500 })
    }
    revalidatePath("/account", "layout")
    revalidatePath("/admin", "layout")
    revalidatePath("/track")
  }

  return Response.json({ ok: true })
}
