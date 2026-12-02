/**
 * Which orders this admin has already opened (browser only, localStorage). One place for the "New" chip on the
 * orders list and the "new orders" count in the menu, so they always agree. Client-side only.
 */
const SEEN_ORDERS_KEY = "admin_seen_orders"
const MAX_SEEN_ORDERS = 500
export const SEEN_ORDERS_EVENT = "kk-seen-orders-changed"

export function readSeenOrders(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_ORDERS_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === "string"))
    }
  } catch {}
  return new Set()
}

export function writeSeenOrders(ids: Set<string>) {
  try {
    const list = Array.from(ids).slice(-MAX_SEEN_ORDERS)
    localStorage.setItem(SEEN_ORDERS_KEY, JSON.stringify(list))
  } catch {}
  // the "storage" event only reaches OTHER tabs; tell this tab's menu badge too
  try {
    window.dispatchEvent(new Event(SEEN_ORDERS_EVENT))
  } catch {}
}
