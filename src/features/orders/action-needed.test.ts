import { describe, expect, it } from "vitest"
import { adminActionNeeded, formatWaiting } from "./action-needed"

const NOW = Date.parse("2026-12-10T12:00:00Z")
const base = { status: "confirmed", paymentStatus: "paid", returnStage: null, updatedAt: "2026-12-10T10:00:00Z" } as const
const act = (o: Partial<Parameters<typeof adminActionNeeded>[0]>, now: number | null = NOW) =>
  adminActionNeeded({ ...base, ...o } as Parameters<typeof adminActionNeeded>[0], now)

describe("adminActionNeeded", () => {
  it("words what each open order is waiting for", () => {
    expect(act({ status: "confirmed" })?.label).toBe("Pack order")
    expect(act({ status: "packed" })?.label).toBe("Ship order")
    expect(act({ status: "pending", paymentStatus: "paid" })?.label).toBe("Confirm order")
    expect(act({ status: "pending", paymentStatus: "submitted" })?.label).toBe("Verify payment")
    expect(act({ status: "cancelled", paymentStatus: "paid" })?.label).toBe("Send refund")
  })

  it("a cancelled order whose UTR was never verified says 'Check payment', not 'Send refund'", () => {
    expect(act({ status: "cancelled", paymentStatus: "submitted" })?.label).toBe("Check payment")
  })

  it("is null when nothing is for the admin to do", () => {
    expect(act({ status: "pending", paymentStatus: "pending" })).toBeNull()
    expect(act({ status: "shipped" })).toBeNull()
    expect(act({ status: "delivered" })).toBeNull()
    expect(act({ status: "cancelled", paymentStatus: "refunded" })).toBeNull()
  })

  it("flags return work on delivered orders", () => {
    const stage = (key: string) => ({ key }) as never
    expect(act({ status: "delivered", returnStage: stage("requested") })?.label).toBe("Decide on return")
    expect(act({ status: "delivered", returnStage: stage("approved") })?.label).toBe("Receive returned goods")
    expect(act({ status: "delivered", returnStage: stage("received") })?.label).toBe("Send refund")
    expect(act({ status: "delivered", returnStage: stage("rejected") })).toBeNull()
  })

  it("escalates with waiting time and never reads the clock itself", () => {
    expect(act({ updatedAt: "2026-12-10T10:00:00Z" })?.urgency).toBe("normal")
    expect(act({ updatedAt: "2026-12-09T08:00:00Z" })?.urgency).toBe("warn")
    expect(act({ updatedAt: "2026-12-06T08:00:00Z" })?.urgency).toBe("urgent")
    expect(act({}, null)).toMatchObject({ ageHours: null, urgency: "normal" })
  })

  it("formats the waiting time compactly", () => {
    expect(formatWaiting(0)).toBe("1h")
    expect(formatWaiting(5)).toBe("5h")
    expect(formatWaiting(49)).toBe("2d")
  })
})
