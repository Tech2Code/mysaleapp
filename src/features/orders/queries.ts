import "server-only"
import { requireUser } from "@/features/auth/guards"
import { getActiveProducts } from "@/features/products/queries"
import { getStoreSettings } from "@/features/settings/queries"
import { getServerSupabase } from "@/lib/supabase/server"
import { searchTokens, tokenOrFilter } from "@/lib/search-tokens"
import { resolveCustomerPeriod } from "./customer-period"
import { MY_ORDER_TABS, MY_ORDERS_PAGE_SIZE, type MyOrderTab, type MyOrdersFilters } from "./my-orders-filters"
import { mapOrder, mapOrderWithHistory, type Order, type OrderRow, type OrderWithHistory } from "./types"

const WITH_HISTORY = "*, history:order_status_history(status, changed_at), returns:order_returns(id, items, reason, refunded, resolution_type, created_at), return_requests(id, items, reason, details, status, admin_note, created_at, decided_at, pickup_date, picked_up_at, resolution_type, exchange_preference, exchange_mode, exchange_status, exchange_shipped_at, exchange_delivered_at, exchange_tracking, exchange_shipping)"
const LIST_SELECT = "*, returns:order_returns(refunded, resolution_type, created_at), return_requests(status, created_at, decided_at, admin_note, pickup_date, picked_up_at, resolution_type, exchange_preference, exchange_mode, exchange_status, exchange_shipped_at, exchange_delivered_at, exchange_tracking)"

type Supabase = Awaited<ReturnType<typeof getServerSupabase>>
export type MyOrdersCounts = Record<MyOrderTab, number>
export type MyOrdersData = { orders: Order[]; total: number; outside: Order[]; counts: MyOrdersCounts }

/** How many return-linked order ids the Refund tab looks up (they go into one URL; the newest win). */
const REFUND_ID_LIMIT = 100
const NO_ID = "00000000-0000-0000-0000-000000000000"

/** The Refund tab: refunded / part-refunded, a cancelled order with money to give back, or any order with a return. */
async function refundOrFilter(supabase: Supabase): Promise<string> {
  const ids = new Set<string>()
  for (const table of ["return_requests", "order_returns"] as const) {
    const { data, error } = await supabase.from(table).select("order_id").order("created_at", { ascending: false }).limit(REFUND_ID_LIMIT)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) ids.add(r.order_id as string)
  }
  const list = ids.size ? [...ids].slice(0, REFUND_ID_LIMIT) : [NO_ID]
  return `payment_status.eq.refunded,refunded_amount.gt.0,and(status.eq.cancelled,payment_status.in.(paid,submitted)),id.in.(${list.join(",")})`
}

/** The status tab and the search words, on any builder of the customer's orders (one definition for the list, the extras and the counts). */
function narrow<Q>(query: Q, tab: MyOrderTab, q: string, refundFilter: string): Q {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let b = query as any
  if (tab === "active") b = b.not("status", "in", "(delivered,cancelled)")
  else if (tab === "delivered" || tab === "cancelled") b = b.eq("status", tab)
  else if (tab === "refund") b = b.or(refundFilter)
  // every word must match somewhere in the order (code, items, address, tracking, UTR...), in any order
  for (const token of searchTokens(q)) b = b.or(tokenOrFilter(token, ["order_search_text"]))
  return b as Q
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

/**
 * One page of the customer's orders: those placed inside the selected period, newest first, narrowed by the status tab and
 * the search. Orders still in progress that were placed OUTSIDE the period are returned separately (`getMyOrdersExtras`).
 */
export async function listMyOrders(f: MyOrdersFilters, page: number): Promise<{ orders: Order[]; total: number }> {
  const user = await requireUser("/account/orders")
  const supabase = await getServerSupabase()
  const period = resolveCustomerPeriod({ period: f.period }, f.today)
  const from = (Math.max(1, page) - 1) * MY_ORDERS_PAGE_SIZE
  const refundFilter = f.status === "refund" ? await refundOrFilter(supabase) : ""
  let query = supabase
    .from("orders")
    .select(LIST_SELECT, { count: "exact" })
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .range(from, from + MY_ORDERS_PAGE_SIZE - 1)
  if (period.startIso) query = query.gte("created_at", period.startIso)
  if (period.endIso) query = query.lt("created_at", period.endIso)
  const { data, error, count } = await narrow(query, f.status, f.q, refundFilter).returns<OrderRow[]>()
  // PGRST103: the page is past the end (the list shrank meanwhile): nothing more to show
  if (error?.code === "PGRST103") return { orders: [], total: count ?? 0 }
  if (error) throw new Error(error.message)
  return { orders: (data ?? []).map(mapOrder), total: count ?? 0 }
}

/** Everything the first page needs besides its orders: the in-progress orders outside the period, and the count on each status tab. */
async function getMyOrdersExtras(f: MyOrdersFilters): Promise<{ outside: Order[]; counts: MyOrdersCounts }> {
  const user = await requireUser("/account/orders")
  const supabase = await getServerSupabase()
  const period = resolveCustomerPeriod({ period: f.period }, f.today)
  const refundFilter = await refundOrFilter(supabase)
  const outsideConds = [period.startIso ? `created_at.lt.${period.startIso}` : null, period.endIso ? `created_at.gte.${period.endIso}` : null].filter((c): c is string => c !== null)
  const inPeriodConds = [period.startIso ? `created_at.gte.${period.startIso}` : null, period.endIso ? `created_at.lt.${period.endIso}` : null].filter((c): c is string => c !== null)

  // Orders in progress are always listed, whatever the period; finished ones only inside it (the tab counts cover both groups).
  const outsideQuery =
    outsideConds.length === 0
      ? Promise.resolve([] as Order[])
      : Promise.resolve(
          narrow(
            supabase.from("orders").select(LIST_SELECT).eq("user_id", user.id).not("status", "in", "(delivered,cancelled)").or(outsideConds.join(",")).order("created_at", { ascending: false }).limit(50),
            f.status,
            f.q,
            refundFilter
          ).returns<OrderRow[]>()
        ).then(({ data, error }) => {
          if (error) throw new Error(error.message)
          return (data ?? []).map(mapOrder)
        })
  const count = async (tab: MyOrderTab) => {
    let head = supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", user.id)
    if (inPeriodConds.length > 0) head = head.or(`status.not.in.(delivered,cancelled),and(${inPeriodConds.join(",")})`)
    const { count: n, error } = await narrow(head, tab, f.q, refundFilter)
    if (error) throw new Error(error.message)
    return n ?? 0
  }
  const [outside, ...tabCounts] = await Promise.all([outsideQuery, ...MY_ORDER_TABS.map(count)])
  return { outside, counts: Object.fromEntries(MY_ORDER_TABS.map((t, i) => [t, tabCounts[i]])) as MyOrdersCounts }
}

/** The first page of "My orders" with everything around it (page 1 only: later pages come from `loadMoreMyOrders`). */
export async function getMyOrders(f: MyOrdersFilters): Promise<MyOrdersData> {
  const [list, extras] = await Promise.all([listMyOrders(f, 1), getMyOrdersExtras(f)])
  return { ...list, ...extras }
}

export async function getMyOrder(code: string, nextPath = `/account/orders/${code}`): Promise<OrderWithHistory | null> {
  const user = await requireUser(nextPath)
  const supabase = await getServerSupabase()
  const fetchOrder = (selectStr: string) =>
    supabase
      .from("orders")
      .select(selectStr)
      .eq("user_id", user.id)
      .eq("order_code", code.toUpperCase())
      .maybeSingle<OrderRow>()

  const [initialRes, products, shop] = await Promise.all([
    fetchOrder(WITH_HISTORY),
    getActiveProducts(),
    getStoreSettings(),
  ])
  const { data, error } = initialRes
  if (error) throw new Error(error.message)
  if (!data) return null
  const order = mapOrderWithHistory(data)
  const byId = new Map(products.map((p) => [p.id, p]))
  return {
    ...order,
    items: order.items.map((item) => {
      const live = byId.get(item.productId)
      const resolvedAspects =
        item.reviewAspects && item.reviewAspects.length > 0
          ? item.reviewAspects
          : live?.reviewAspects && live.reviewAspects.length > 0
            ? live.reviewAspects
            : live?.category?.reviewAspects && live.category.reviewAspects.length > 0
              ? live.category.reviewAspects
              : undefined
      return {
        ...item,
        returnWindowDays:
          item.returnWindowDays ?? live?.returnWindowDays ?? shop.returnWindowDays,
        reviewAspects: resolvedAspects,
      }
    }),
  }
}
