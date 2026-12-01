import type { Metadata } from "next"
import { connection } from "next/server"
import { MyOrdersView } from "@/components/account/account-views"
import { resolveCustomerPeriod } from "@/features/orders/customer-period"
import { istDayKey } from "@/features/orders/dashboard-range"
import { getMyOrders } from "@/features/orders/queries"
import { getStoreSettings } from "@/features/settings/queries"
import { firstParam } from "@/lib/validation"

export const metadata: Metadata = { title: "My orders", robots: { index: false, follow: false } }

export default async function MyOrdersPage({ searchParams }: PageProps<"/account/orders">) {
  const sp = await searchParams
  await connection()
  const today = istDayKey(new Date())
  const period = resolveCustomerPeriod({ period: firstParam(sp.period) }, today)
  const filters = {
    period: period.value,
    status: firstParam(sp.status),
    today,
  }
  const [orders, shop] = await Promise.all([getMyOrders(filters), getStoreSettings()])
  return <MyOrdersView orders={orders} shop={shop} filters={filters} />
}
