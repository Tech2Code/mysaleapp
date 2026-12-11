import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase, type Call, type Result } from "../../../test/fake-supabase"

const mocks = vi.hoisted(() => ({
  getServerSupabase: vi.fn(),
  service: vi.fn(),
  limited: vi.fn(),
  adapter: { createOrderSession: vi.fn(), verifyClientPayment: vi.fn() },
  settings: { paymentMode: "gateway", paymentGateway: "razorpay" } as Record<string, unknown>,
}))
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: mocks.getServerSupabase }))
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("@/features/security/rate-limit", () => ({ RATE_LIMIT_MESSAGE: "Too many attempts.", limited: mocks.limited }))
vi.mock("@/features/addresses/server", () => ({ addAddressFromOrder: vi.fn() }))
vi.mock("@/features/products/queries", () => ({ CACHE_TAGS: { products: "products" }, getProductsByIds: vi.fn(async () => []) }))
vi.mock("@/features/settings/queries", async () => {
  const { DEFAULT_SETTINGS } = await import("@/features/settings/defaults")
  return { getStoreSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, ...mocks.settings })) }
})
vi.mock("./payment-gateway", () => ({
  getServiceRoleSupabase: mocks.service,
  isGatewayConfigured: () => true,
  getGatewayAdapter: () => mocks.adapter,
}))

import { createGatewayCheckoutSession, createGatewayRetrySession, verifyGatewayPayment } from "./actions"

const ID = "11111111-1111-4111-8111-111111111111"
const customer = { name: "AUDIT TEST", phone: "9876543210", address: "12 Test Street, Some Area", city: "Mumbai", state: "Maharashtra", pincode: "400001" }
const code = "KK-ABC123"
const session = { gatewayOrderId: "order_new", provider: "razorpay", customerName: "A", customerPhone: "9" }
const rpcNames = (calls: Call[]) => calls.filter((c) => c.kind === "rpc").map((c) => c.name)

function setupShop(handler: (c: Call) => Result = () => ({ data: null })) {
  const shop = fakeSupabase(handler, null)
  mocks.getServerSupabase.mockResolvedValue(shop.client)
  return shop
}
function setupService(handler: (c: Call) => Result) {
  const svc = fakeSupabase(handler)
  mocks.service.mockReturnValue(svc.client)
  return svc
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.limited.mockResolvedValue(false)
  mocks.settings = { paymentMode: "gateway", paymentGateway: "razorpay" }
  mocks.adapter.createOrderSession.mockResolvedValue(session)
})

describe("createGatewayCheckoutSession", () => {
  const input = { customer, items: [{ productId: ID, quantity: 1 }], expectedTotal: 450 }
  const created = { data: { order_code: code, total: 150, subtotal: 100, shipping_fee: 50, shipping_fee_original: 50, extra_fees: [], promo_code: null, discount_amount: 0 } }

  it("refuses when the store is not in gateway mode and creates nothing", async () => {
    mocks.settings = { paymentMode: "manual_upi" }
    const shop = setupShop()
    setupService(() => ({ data: null }))
    const r = await createGatewayCheckoutSession(input)
    expect(r.ok).toBe(false)
    expect(shop.calls).toHaveLength(0)
  })

  it("cancels the order when the gateway session cannot be created (no orphan order)", async () => {
    mocks.adapter.createOrderSession.mockRejectedValue(new Error("gateway down"))
    const shop = setupShop((c) => (c.name === "create_order" ? created : { data: null }))
    setupService(() => ({ data: null }))
    const r = await createGatewayCheckoutSession(input)
    expect(r.ok).toBe(false)
    expect(rpcNames(shop.calls)).toEqual(["create_order", "cancel_order"])
  })

  it("cancels the order when the session cannot be stored", async () => {
    const shop = setupShop((c) => (c.name === "create_order" ? created : { data: null }))
    setupService(() => ({ error: { message: "boom" } }))
    const r = await createGatewayCheckoutSession(input)
    expect(r.ok).toBe(false)
    expect(rpcNames(shop.calls)).toContain("cancel_order")
  })

  it("on success stores the session and returns it", async () => {
    setupShop((c) => (c.name === "create_order" ? created : { data: null }))
    const svc = setupService(() => ({ data: null }))
    const r = await createGatewayCheckoutSession(input)
    expect(r).toMatchObject({ ok: true, data: { orderCode: code, total: 150, session: { gatewayOrderId: "order_new" } } })
    expect(svc.calls.map((c) => c.name)).toEqual(["record_gateway_session"])
  })
})

describe("createGatewayRetrySession", () => {
  const input = { code, phoneLast4: "3210" }
  const row = (extra = {}) => ({ data: { ok: true, isOwner: false, orderCode: code, total: 150, paymentGateway: "razorpay", gatewayOrderId: "order_old", ...extra } })

  it("asks the adapter to REUSE the existing gateway order (one payment per order)", async () => {
    setupShop()
    setupService(() => row())
    mocks.adapter.createOrderSession.mockResolvedValue({ ...session, gatewayOrderId: "order_old" })
    const r = await createGatewayRetrySession(input)
    expect(r.ok).toBe(true)
    expect(mocks.adapter.createOrderSession).toHaveBeenCalledWith(expect.objectContaining({ reuseGatewayOrderId: "order_old" }))
  })

  it("re-stamps the session even when the gateway order is reused (keeps the expiry job away while the customer pays)", async () => {
    setupShop()
    const svc = setupService(() => row())
    mocks.adapter.createOrderSession.mockResolvedValue({ ...session, gatewayOrderId: "order_old" })
    await createGatewayRetrySession(input)
    expect(rpcNames(svc.calls)).toEqual(["get_order_for_gateway", "record_gateway_session"])
  })

  it("stores a new gateway order id when the old one could not be reused", async () => {
    setupShop()
    const svc = setupService(() => row())
    await createGatewayRetrySession(input)
    expect(rpcNames(svc.calls)).toEqual(["get_order_for_gateway", "record_gateway_session"])
  })

  it("never reuses an order from another provider", async () => {
    setupShop()
    setupService(() => row({ paymentGateway: "stripe" }))
    await createGatewayRetrySession(input)
    expect(mocks.adapter.createOrderSession).toHaveBeenCalledWith(expect.objectContaining({ reuseGatewayOrderId: null }))
  })

  it("hides the name and phone from someone who is not the order owner", async () => {
    setupShop()
    setupService(() => row({ customerName: "Real Name", phone: "9876543210" }))
    const r = await createGatewayRetrySession(input)
    expect(r).toMatchObject({ ok: true, data: { session: { customerName: "", customerPhone: "" } } })
    expect(mocks.adapter.createOrderSession).toHaveBeenCalledWith(expect.objectContaining({ customerName: "Customer", customerPhone: "" }))
  })

  it("says the payment is already received when the gateway order is paid", async () => {
    setupShop()
    setupService(() => row())
    mocks.adapter.createOrderSession.mockRejectedValue(new Error("ALREADY_PAID_AT_GATEWAY"))
    const r = await createGatewayRetrySession(input)
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("already received") })
  })

  it("stops when rate limited", async () => {
    mocks.limited.mockResolvedValue(true)
    const svc = setupService(() => row())
    const r = await createGatewayRetrySession(input)
    expect(r).toMatchObject({ ok: false, error: "Too many attempts." })
    expect(svc.calls).toHaveLength(0)
  })
})

describe("verifyGatewayPayment", () => {
  const input = { code, phoneLast4: "3210", gatewayOrderId: "order_1", paymentId: "pay_ABCDEF123456", signature: "s".repeat(32) }
  const order = (extra = {}) => ({
    data: { order_code: code, phone: "9876543210", status: "pending", payment_status: "pending", payment_reference: null, payment_gateway: "razorpay", gateway_order_id: "order_1", total: 150, ...extra },
  })
  const MISMATCH = "We could not find that payment session"
  const handler = (o: Result, confirm: Result = { data: { confirmed: true, orderCode: code } }) => (c: Call) => (c.kind === "rpc" ? confirm : o)

  beforeEach(() => mocks.adapter.verifyClientPayment.mockResolvedValue({ ok: true, paymentReference: "pay_ABCDEF123456", method: "upi", amountInr: 150 }))

  it.each([
    ["unknown order", { data: null }],
    ["wrong last 4", order({ phone: "9876540000" })],
    ["wrong gateway order", order({ gateway_order_id: "order_other" })],
    ["no gateway order stored", order({ gateway_order_id: null })],
  ])("gives one identical answer for %s and never reaches the adapter", async (_n, o) => {
    setupService(handler(o))
    const r = await verifyGatewayPayment(input)
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(MISMATCH) })
    expect(mocks.adapter.verifyClientPayment).not.toHaveBeenCalled()
  })

  it("does not confirm when the signature check fails", async () => {
    mocks.adapter.verifyClientPayment.mockResolvedValue({ ok: false, error: "Bad signature" })
    const svc = setupService(handler(order()))
    const r = await verifyGatewayPayment(input)
    expect(r).toMatchObject({ ok: false, error: "Bad signature" })
    expect(rpcNames(svc.calls)).toEqual([])
  })

  it("confirms a valid payment through the RPC with the stored amount", async () => {
    const svc = setupService(handler(order()))
    const r = await verifyGatewayPayment(input)
    expect(r).toMatchObject({ ok: true, data: { confirmed: true, orderCode: code } })
    const rpc = svc.calls.find((c) => c.kind === "rpc")
    expect(rpc?.args).toMatchObject({ p_code: code, p_gateway_order_id: "order_1", p_amount: 150 })
  })

  it("hands the database the amount the gateway captured, not the stored total, so a short payment is caught there", async () => {
    mocks.adapter.verifyClientPayment.mockResolvedValue({ ok: true, paymentReference: "pay_ABCDEF123456", method: "upi", amountInr: 99 })
    const svc = setupService(handler(order()))
    await verifyGatewayPayment(input)
    expect(svc.calls.find((c) => c.kind === "rpc")?.args).toMatchObject({ p_amount: 99 })
  })

  it("is idempotent for the same payment id and refuses a different one on a paid order", async () => {
    setupService(handler(order({ payment_status: "paid", payment_reference: "pay_ABCDEF123456", status: "confirmed" })))
    expect(await verifyGatewayPayment(input)).toMatchObject({ ok: true, data: { confirmed: true } })
    setupService(handler(order({ payment_status: "paid", payment_reference: "pay_OTHER0000000" })))
    expect(await verifyGatewayPayment(input)).toMatchObject({ ok: false, error: "This order is already marked as paid." })
  })
})
