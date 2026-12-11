import { LIMITS } from "@/lib/validation"
import { DEFAULT_CUSTOMER_PERIOD, resolveCustomerPeriod } from "./customer-period"

/** The customer's "My orders" list: the URL (`?period=&status=&q=`) is the state, the server filters and pages. Pure, no I/O. */
export const MY_ORDERS_PAGE_SIZE = 12
export const MY_ORDER_TABS = ["all", "active", "delivered", "cancelled", "refund"] as const
export type MyOrderTab = (typeof MY_ORDER_TABS)[number]

export type MyOrdersFilters = {
  /** Normalised period value, see `resolveCustomerPeriod`. */
  period: string
  status: MyOrderTab
  /** Cleaned search text ("" = no search). */
  q: string
  /** IST day key the period is measured from. */
  today: string
}

/** Letters, digits, spaces and hyphens only: nothing in the text can change a PostgREST filter. */
export function cleanOrderSearch(raw: string | undefined): string {
  return (raw ?? "").replace(/[^\p{L}\p{M}0-9\s-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, LIMITS.orderSearch.max)
}

export function parseMyOrdersFilters(sp: { period?: string; status?: string; q?: string }, today: string): MyOrdersFilters {
  return {
    period: resolveCustomerPeriod({ period: sp.period }, today).value,
    status: (MY_ORDER_TABS as readonly string[]).includes(sp.status ?? "") ? (sp.status as MyOrderTab) : "all",
    q: cleanOrderSearch(sp.q),
    today,
  }
}

/** Changes whenever the server would send a different list (used to key the list and to know when an answer has arrived). */
export const myOrdersSignature = (f: Pick<MyOrdersFilters, "period" | "status" | "q">) => `${f.period}|${f.status}|${f.q}`

export function myOrdersHref(f: Pick<MyOrdersFilters, "period" | "status" | "q">): string {
  const sp = new URLSearchParams()
  if (f.period !== DEFAULT_CUSTOMER_PERIOD) sp.set("period", f.period)
  if (f.status !== "all") sp.set("status", f.status)
  if (f.q) sp.set("q", f.q)
  return `/account/orders${sp.size ? `?${sp}` : ""}`
}
