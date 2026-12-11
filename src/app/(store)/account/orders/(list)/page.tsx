import type { Metadata } from "next"
import { connection } from "next/server"
import { MyOrdersView } from "@/components/account/account-views"
import { istDayKey } from "@/features/orders/dashboard-range"
import { parseMyOrdersFilters } from "@/features/orders/my-orders-filters"
import { getMyOrders } from "@/features/orders/queries"
import { firstParam } from "@/lib/validation"

export const metadata: Metadata = { title: "My orders", robots: { index: false, follow: false } }

export default async function MyOrdersPage({ searchParams }: PageProps<"/account/orders">) {
  const sp = await searchParams
  await connection()
  const filters = parseMyOrdersFilters({ period: firstParam(sp.period), status: firstParam(sp.status), q: firstParam(sp.q) }, istDayKey(new Date()))
  const data = await getMyOrders(filters)
  return <MyOrdersView data={data} filters={filters} />
}
