import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase, has, type Call } from "../../../test/fake-supabase"
import { ORDER_VIEWS, isOrderView } from "./views"

const mocks = vi.hoisted(() => ({ getServerSupabase: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: mocks.getServerSupabase }))
vi.mock("@/features/auth/guards", () => ({ requireAdmin: vi.fn(async () => ({ id: "admin" })) }))

import { getOrderFilterCounts, listOrders } from "./admin-queries"
import {
  hasValidPasswordResetCookie,
  parseAdminPinCookie,
  signAdminPinCookie,
  signPasswordResetCookie,
} from "@/lib/supabase/proxy"

const NONE = "00000000-0000-0000-0000-000000000000"

function setup(pendingRequestOrderIds: string[] = []) {
  const fake = fakeSupabase((call: Call) => {
    if (call.name === "return_requests") return { data: pendingRequestOrderIds.map((order_id) => ({ order_id })) }
    return { data: [], count: 0 }
  })
  mocks.getServerSupabase.mockResolvedValue(fake.client)
  return fake
}
const ordersCall = (calls: Call[]) => calls.find((c) => c.name === "orders")!

describe("order views (dashboard tile and list share one filter)", () => {
  beforeEach(() => vi.clearAllMocks())

  it("every declared view is recognised, nothing else is", () => {
    for (const v of Object.keys(ORDER_VIEWS)) expect(isOrderView(v)).toBe(true)
    expect(isOrderView("nope")).toBe(false)
    expect(isOrderView(undefined)).toBe(false)
  })

  it("to-verify: payment submitted, not cancelled", async () => {
    const { calls } = setup()
    await listOrders({ view: "to-verify" })
    const c = ordersCall(calls)
    expect(has(c, "eq", "payment_status", "submitted")).toBe(true)
    expect(has(c, "neq", "status", "cancelled")).toBe(true)
  })

  it("awaiting-payment: pending order with payment pending/failed (twin of isAwaitingPayment)", async () => {
    const { calls } = setup()
    await listOrders({ view: "awaiting-payment" })
    const c = ordersCall(calls)
    expect(has(c, "eq", "status", "pending")).toBe(true)
    expect(has(c, "in", "payment_status", ["pending", "failed"])).toBe(true)
  })

  it("to-ship: confirmed or packed", async () => {
    const { calls } = setup()
    await listOrders({ view: "to-ship" })
    expect(has(ordersCall(calls), "in", "status", ["confirmed", "packed"])).toBe(true)
  })

  it("return-requests: looks up only 'requested' rows and filters orders to those ids", async () => {
    const { calls } = setup(["a", "b"])
    await listOrders({ view: "return-requests" })
    const rr = calls.find((c) => c.name === "return_requests")!
    expect(has(rr, "eq", "status", "requested")).toBe(true)
    expect(has(ordersCall(calls), "in", "id", ["a", "b"])).toBe(true)
  })

  it("return-requests with none waiting matches nothing (impossible id), not everything", async () => {
    const { calls } = setup([])
    await listOrders({ view: "return-requests" })
    expect(has(ordersCall(calls), "in", "id", [NONE])).toBe(true)
  })

  it("a view replaces the status/payment filters; without a view they apply", async () => {
    let s = setup()
    await listOrders({ view: "to-ship", status: "delivered", payment: "paid" })
    expect(has(ordersCall(s.calls), "eq", "status", "delivered")).toBe(false)
    s = setup()
    await listOrders({ status: "delivered", payment: "pending" })
    const c = ordersCall(s.calls)
    expect(has(c, "eq", "status", "delivered")).toBe(true)
    expect(has(c, "eq", "payment_status", "pending")).toBe(true)
    expect(has(c, "neq", "status", "cancelled")).toBe(true)
  })

  it("an unknown view is ignored", async () => {
    const { calls } = setup()
    await listOrders({ view: "bogus" })
    expect(calls.some((c) => c.name === "return_requests")).toBe(false)
  })

  it("search strips PostgREST filter syntax characters", async () => {
    const { calls } = setup()
    await listOrders({ q: "a,b).or(x.eq.1" })
    const or = ordersCall(calls).ops.find(([m]) => m === "or")![1][0] as string
    expect(or).toBe("order_code.ilike.%aborxeq1%,phone.ilike.%aborxeq1%,customer_name.ilike.%aborxeq1%,payment_reference.ilike.%aborxeq1%")
  })

  it("payment filter: refund-due finds cancelled orders with paid/submitted payment, and paid/submitted do not hide cancelled orders", async () => {
    let s = setup()
    await listOrders({ payment: "refund-due" })
    let c = ordersCall(s.calls)
    expect(has(c, "eq", "status", "cancelled")).toBe(true)
    expect(has(c, "in", "payment_status", ["paid", "submitted"])).toBe(true)

    s = setup()
    await listOrders({ payment: "paid" })
    c = ordersCall(s.calls)
    expect(has(c, "eq", "payment_status", "paid")).toBe(true)
    expect(has(c, "neq", "status", "cancelled")).toBe(false)
  })

  it("date filter restricts created_at on normal browsing and bypasses on search or action views", async () => {
    let s = setup()
    await listOrders({ year: "2025", month: "all" })
    let c = ordersCall(s.calls)
    // "All orders" is strictly the chosen period; work outside it is reached through the Needs action tab
    expect(c.ops.some(([m, a]) => m === "gte" && a[0] === "created_at")).toBe(true)
    expect(c.ops.some(([m, a]) => m === "lt" && a[0] === "created_at")).toBe(true)

    s = setup()
    await listOrders({ year: "2025", month: "all", view: "to-verify" })
    c = ordersCall(s.calls)
    expect(c.ops.some(([m]) => m === "gte")).toBe(false)

    s = setup()
    await listOrders({ year: "2025", month: "all", q: "KK-123" })
    c = ordersCall(s.calls)
    expect(c.ops.some(([m]) => m === "gte")).toBe(false)
  })

  it("status, payment and period narrow the Needs action list, but not a specific queue", async () => {
    let s = setup()
    await listOrders({ view: "needs-action", status: "packed", payment: "paid", year: "2025", month: "all" })
    let c = ordersCall(s.calls)
    expect(has(c, "eq", "needs_action", true)).toBe(true)
    expect(has(c, "eq", "status", "packed")).toBe(true)
    expect(has(c, "eq", "payment_status", "paid")).toBe(true)
    expect(c.ops.some(([m, a]) => m === "gte" && a[0] === "created_at")).toBe(true)

    s = setup()
    await listOrders({ view: "to-ship", status: "packed", year: "2025", month: "all" })
    c = ordersCall(s.calls)
    expect(has(c, "eq", "status", "packed")).toBe(false)
    expect(c.ops.some(([m]) => m === "gte")).toBe(false)
  })

  it("getOrderFilterCounts takes the status and payment badges from one RPC scoped to the active period", async () => {
    const fake = fakeSupabase((call: Call) =>
      call.name === "admin_order_counts"
        ? { data: { status: { pending: 3, packed: 1 }, payment: { submitted: 2, failed: 0, pending: 4, paid: 5, "refund-due": 1, refunded: 0 } } }
        : { data: [], count: 0 }
    )
    mocks.getServerSupabase.mockResolvedValue(fake.client)
    const counts = await getOrderFilterCounts({ year: "2025", month: "all" })
    const rpcCalls = fake.calls.filter((c) => c.kind === "rpc" && c.name === "admin_order_counts")
    expect(rpcCalls).toHaveLength(1)
    expect(rpcCalls[0]!.args).toMatchObject({ p_start: expect.any(String), p_end: expect.any(String) })
    expect(counts.status.pending).toBe(3)
    expect(counts.status.delivered).toBe(0)
    expect(counts.payment).toEqual({ submitted: 2, failed: 0, pending: 4, paid: 5, "refund-due": 1, refunded: 0 })
    // the all-time "Needs action" count is deliberately not scoped to the period
    expect(fake.calls.some((c) => c.name === "orders" && has(c, "eq", "needs_action", true))).toBe(true)
    expect(typeof counts.needsActionOutsidePeriod).toBe("number")
    // no per-badge count queries any more
    expect(fake.calls.some((c) => c.name === "orders" && has(c, "eq", "payment_status", "submitted"))).toBe(false)
  })

  it("getOrderFilterCounts fails loudly when the counts RPC errors (never shows silent zeros)", async () => {
    const fake = fakeSupabase((call: Call) => (call.name === "admin_order_counts" ? { error: { message: "boom" } } : { data: [], count: 0 }))
    mocks.getServerSupabase.mockResolvedValue(fake.client)
    await expect(getOrderFilterCounts()).rejects.toThrow(/order counts/)
  })
})

describe("signed auth and PIN cookies", () => {
  it("verifies signed password reset cookies and rejects forged or cross-user values", () => {
    const token = signPasswordResetCookie("admin", "user-123")
    expect(hasValidPasswordResetCookie(token, "admin", "user-123")).toBe(true)
    expect(hasValidPasswordResetCookie("1", "admin", "user-123")).toBe(false)
    expect(hasValidPasswordResetCookie(token, "customer", "user-123")).toBe(false)
    expect(hasValidPasswordResetCookie(token, "admin", "other-user")).toBe(false)
    const expired = signPasswordResetCookie("admin", "user-123", Date.now() - 20 * 60 * 1000)
    expect(hasValidPasswordResetCookie(expired, "admin", "user-123")).toBe(false)
  })

  it("verifies signed admin PIN cookies and invalidates cookies issued before pinUpdatedAt", () => {
    const now = Date.now()
    const unlockedToken = signAdminPinCookie("admin-1", now)
    expect(parseAdminPinCookie(unlockedToken, "admin-1")).toEqual({
      valid: true,
      manualLock: false,
      unlockedAt: Math.floor(now),
    })
    const lockedToken = signAdminPinCookie("admin-1", "locked")
    expect(parseAdminPinCookie(lockedToken, "admin-1")).toEqual({
      valid: true,
      manualLock: true,
      unlockedAt: 0,
    })
    // Forged plaintext or wrong user is rejected
    expect(parseAdminPinCookie("9999999999999", "admin-1").valid).toBe(false)
    expect(parseAdminPinCookie("locked", "admin-1").valid).toBe(false)
    expect(parseAdminPinCookie(unlockedToken, "admin-2").valid).toBe(false)
    // Cookie older than pinUpdatedAt is rejected
    const futureUpdate = new Date(now + 10_000).toISOString()
    expect(parseAdminPinCookie(unlockedToken, "admin-1", futureUpdate).valid).toBe(false)
  })
})
