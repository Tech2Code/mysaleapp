import type { Metadata } from "next"
import { connection } from "next/server"
import { OrdersView } from "@/components/admin/orders-view"
import { countNeedsActionMatching, getOrderFilterCounts, getOrdersNeedingActionCount, listOrders } from "@/features/orders/admin-queries"
import { istDayKey, resolveOrderPeriod } from "@/features/orders/dashboard-range"
import { firstParam } from "@/lib/validation"
import { isOrderView } from "@/features/orders/views"

export const metadata: Metadata = { title: "Orders" }

const one = firstParam

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const sp = await searchParams
  await connection()
  const today = istDayKey(new Date())
  // "All orders" is all time: a year/month applies only when one is in the URL
  const period = resolveOrderPeriod({ year: one(sp.year) ?? "all", month: one(sp.month) }, today)
  // A bare /admin/orders opens the Needs-action queue when anything is waiting, so nothing can sit unseen.
  // "All orders" is requested explicitly (?tab=all, set by the filter bar).
  const hasAnyParam = Object.values(sp).some((v) => v !== undefined)
  const view = !hasAnyParam && (await getOrdersNeedingActionCount()) > 0 ? "needs-action" : one(sp.view)
  const filters = {
    status: one(sp.status),
    payment: one(sp.payment),
    view,
    q: one(sp.q),
    page: one(sp.page),
    year: period.year,
    month: period.month,
    today,
  }
  // a specific queue (To pack & ship...) is its own filter: only "Needs action" / All orders are narrowed by period, status, payment
  const narrowable = !isOrderView(filters.view) || filters.view === "needs-action"
  const [{ orders, total }, baseCounts, needsActionMatching] = await Promise.all([
    listOrders(filters),
    getOrderFilterCounts(isOrderView(filters.view) ? {} : { year: period.year, month: period.month, today }),
    narrowable
      ? countNeedsActionMatching({ status: filters.status, payment: filters.payment, year: period.year, month: period.month, today })
      : Promise.resolve(undefined),
  ])
  const filterCounts = { ...baseCounts, needsActionMatching }
  return <OrdersView orders={orders} total={total} filters={filters} filterCounts={filterCounts} />
}
