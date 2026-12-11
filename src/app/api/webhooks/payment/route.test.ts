import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  parse: vi.fn(),
  rpc: vi.fn(),
  service: { current: null as unknown },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }))
vi.mock("@/features/orders/payment-gateway", () => ({
  getGatewayAdapter: () => ({ parseAndVerifyWebhook: mocks.parse }),
  getServiceRoleSupabase: () => mocks.service.current,
}))

import { POST } from "./route"

const paid = { ok: true, event: "paid", orderCode: "KK-ABC123", gatewayOrderId: "order_1", paymentReference: "pay_12345678", amountInr: 499, method: "upi" }
const call = (body = "{}", headers: Record<string, string> = { "x-razorpay-signature": "sig" }, url = "http://x/api/webhooks/payment") =>
  POST(new Request(url, { method: "POST", body, headers }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => undefined)
  mocks.service.current = { rpc: mocks.rpc }
  mocks.rpc.mockResolvedValue({ error: null })
  mocks.parse.mockResolvedValue(paid)
})

describe("payment webhook route", () => {
  it("rejects an unknown provider with 400 and a missing service key with 503", async () => {
    expect((await call("{}", {})).status).toBe(400)
    mocks.service.current = null
    expect((await call()).status).toBe(503)
  })

  it("each provider is gated on ITS signature header (PhonePe signs with X-VERIFY), not a fixed list", async () => {
    const phonepe = "http://x/api/webhooks/payment?provider=phonepe"
    expect((await call("{}", { "x-razorpay-signature": "sig" }, phonepe)).status).toBe(401)
    expect(mocks.parse).not.toHaveBeenCalled()
    expect((await call("{}", { "x-verify": "sig" }, phonepe)).status).toBe(200)
    expect(mocks.parse).toHaveBeenCalledTimes(1)
  })

  it("without ?provider= the provider is found from the signature header", async () => {
    expect((await call("{}", { "stripe-signature": "sig" })).status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_gateway_payment", expect.objectContaining({ p_gateway: "stripe" }))
  })

  it("rejects an oversized body with 413 before verifying", async () => {
    expect((await call("x".repeat(262_145))).status).toBe(413)
    expect(mocks.parse).not.toHaveBeenCalled()
  })

  it("answers 401 and never touches the database when the signature is bad", async () => {
    mocks.parse.mockResolvedValue({ ok: false, error: "Invalid webhook signature." })
    expect((await call()).status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("confirms a verified paid event", async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_gateway_payment", expect.objectContaining({ p_code: "KK-ABC123", p_amount: 499 }))
  })

  it.each(["ORDER_NOT_FOUND", "ALREADY_PAID", "AMOUNT_MISMATCH", "DUPLICATE_REFERENCE"])(
    "%s is permanent: 200 so the gateway stops retrying, and it is logged for the owner",
    async (code) => {
      mocks.rpc.mockResolvedValue({ error: { message: code } })
      const res = await call()
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ ignored: true })
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`${code}: order=KK-ABC123`))
    }
  )

  it("a permanent error is stored for the admin (unreconciled payment), once per call, and still answers 200", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "AMOUNT_MISMATCH" } })
    expect((await call()).status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith(
      "log_unreconciled_payment",
      expect.objectContaining({ p_reason: "AMOUNT_MISMATCH", p_order_code: "KK-ABC123", p_payment_reference: "pay_12345678", p_amount: 499 })
    )
  })

  it("ORDER_NOT_FOUND on a gateway-order-only lookup is 500 (the session may not be written yet) and is not stored", async () => {
    mocks.parse.mockResolvedValue({ ...paid, orderCode: undefined })
    mocks.rpc.mockResolvedValue({ error: { message: "ORDER_NOT_FOUND" } })
    expect((await call()).status).toBe(500)
    expect(mocks.rpc).not.toHaveBeenCalledWith("log_unreconciled_payment", expect.anything())
  })

  it("a chunked body with no content-length is cut off at the cap with 413", async () => {
    const big = new Uint8Array(262_145)
    const body = new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(big); c.close() } })
    const res = await POST(new Request("http://x/api/webhooks/payment", { method: "POST", body, headers: { "x-razorpay-signature": "sig" }, duplex: "half" } as RequestInit))
    expect(res.status).toBe(413)
    expect(mocks.parse).not.toHaveBeenCalled()
  })

  it("never tells the caller whether the secret or the signature was the problem", async () => {
    mocks.parse.mockResolvedValue({ ok: false, error: "Missing webhook signature or secret." })
    const res = await call()
    expect(res.status).toBe(401)
    expect(JSON.stringify(await res.json())).not.toContain("secret")
  })

  it("an unsigned call (provider chosen by ?provider=) is 401 before any body is read", async () => {
    const res = await call("{}", {}, "http://x/api/webhooks/payment?provider=razorpay")
    expect(res.status).toBe(401)
    expect(mocks.parse).not.toHaveBeenCalled()
  })

  it("an unknown database error is 500 so the gateway retries", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "connection reset" } })
    expect((await call()).status).toBe(500)
  })

  it("records a failed payment, and a database error there is 500 (retry)", async () => {
    mocks.parse.mockResolvedValue({ ok: true, event: "failed", orderCode: "KK-ABC123", gatewayOrderId: "order_1", reason: "declined" })
    expect((await call()).status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("record_gateway_failure", expect.objectContaining({ p_code: "KK-ABC123" }))
    mocks.rpc.mockResolvedValue({ error: { message: "boom" } })
    expect((await call()).status).toBe(500)
  })

  it("ignores events it does not handle", async () => {
    mocks.parse.mockResolvedValue({ ok: true, event: "ignored" })
    expect((await call()).status).toBe(200)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
