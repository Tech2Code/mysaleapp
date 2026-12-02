import { isAwaitingPayment, type Order } from "./types"

/** How long an order may wait for the admin before it is flagged (hours). */
export const ACTION_WARN_HOURS = 24
export const ACTION_URGENT_HOURS = 72

export type ActionUrgency = "normal" | "warn" | "urgent"

export type ActionNeeded = {
  /** What the admin has to do, e.g. "Verify payment". */
  label: string
  /** Whole hours since the order last changed (null until the client clock is known). */
  ageHours: number | null
  urgency: ActionUrgency
}

type Input = Pick<Order, "status" | "paymentStatus" | "returnStage" | "updatedAt">

/**
 * What an order is waiting for the admin to do, or null. TS twin of the SQL function `needs_action()`
 * (migration 0082): keep the two in step. The SQL decides which orders are LISTED; this only words them.
 * `nowMs` comes from the client after mount (never read the clock while rendering).
 */
export function adminActionNeeded(o: Input, nowMs: number | null): ActionNeeded | null {
  const label = actionLabel(o)
  if (!label) return null
  const ageHours = nowMs === null ? null : Math.max(0, Math.floor((nowMs - new Date(o.updatedAt).getTime()) / 3_600_000))
  const urgency: ActionUrgency =
    ageHours === null ? "normal" : ageHours >= ACTION_URGENT_HOURS ? "urgent" : ageHours >= ACTION_WARN_HOURS ? "warn" : "normal"
  return { label, ageHours, urgency }
}

function actionLabel(o: Input): string | null {
  if (o.status === "cancelled") {
    return o.paymentStatus === "paid" || o.paymentStatus === "submitted" ? "Send refund" : null
  }
  if (o.paymentStatus === "submitted") return "Verify payment"
  const stage = o.returnStage?.key
  if (stage === "requested") return "Decide on return"
  if (stage === "approved" || stage === "picked_up") return "Receive returned goods"
  if (stage === "received" && o.paymentStatus === "paid") return "Send refund"
  if (o.status === "delivered" || o.status === "shipped") return null
  if (isAwaitingPayment(o)) return null // waiting on the customer, nothing for the admin to do
  if (o.status === "pending") return "Confirm order"
  if (o.status === "confirmed") return "Pack order"
  if (o.status === "packed") return "Ship order"
  return null
}

/** "5h", "2d": compact waiting time for the row chip. */
export function formatWaiting(hours: number): string {
  return hours < 24 ? `${Math.max(1, hours)}h` : `${Math.floor(hours / 24)}d`
}
