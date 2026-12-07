import { isAwaitingPayment, type Order } from "./types"

/** How long an order may wait for the admin before it is flagged (hours). */
export const ACTION_WARN_HOURS = 24
export const ACTION_URGENT_HOURS = 72

export type ActionUrgency = "normal" | "warn" | "urgent"

export type ActionNeeded = {
  /** What the admin has to do, e.g. "Verify payment". */
  label: string
  /** One-sentence explanation of what the label means (tooltip). */
  hint: string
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
  return { label, hint: ACTION_HINTS[label] ?? label, ageHours, urgency }
}

/** Plain-language meaning of each action, shown as the chip's hover tooltip. */
const ACTION_HINTS: Record<string, string> = {
  "Send refund": "Order cancelled/returned after payment: send the money back to the customer, then mark the refund done.",
  "Check payment": "Cancelled while the customer's UTR was unverified: if the money reached your bank mark it paid and refund it, otherwise reject the payment.",
  "Verify payment": "Customer says they paid: check the UTR / screenshot in your bank app, then verify or reject the payment.",
  "Decide on return": "Customer asked for a return/exchange: approve or reject the request.",
  "Receive returned goods": "Return approved: the parcel is on its way back. Mark it received once it reaches you.",
  "Confirm order": "New order: check stock and details, then confirm it so the customer knows you accepted it.",
  "Pack order": "Order is confirmed: pack the items, then mark it as packed.",
  "Ship order": "Order is packed: hand it to the courier and add the tracking number to mark it shipped.",
}

function actionLabel(o: Input): string | null {
  if (o.status === "cancelled") {
    if (o.paymentStatus === "submitted") return "Check payment" // cancelled while the UTR was unverified: money may never have arrived
    return o.paymentStatus === "paid" ? "Send refund" : null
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
