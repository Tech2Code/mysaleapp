import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"
import { MyOrderView } from "@/components/account/account-views"
import { getAddressChanges } from "@/features/orders/address-change-queries"
import { getMyOrder } from "@/features/orders/queries"
import { effectiveReturnDays, returnWindow } from "@/features/orders/returns"
import { getStoreSettings } from "@/features/settings/queries"
import Loading from "./loading"

export const metadata: Metadata = { title: "Order details", robots: { index: false, follow: false } }

export default function MyOrderPage({ params }: PageProps<"/account/orders/[code]">) {
  return (
    <Suspense fallback={<Loading />}>
      <MyOrderDetails params={params} />
    </Suspense>
  )
}

async function MyOrderDetails({ params }: Pick<PageProps<"/account/orders/[code]">, "params">) {
  const { code } = await params
  await connection()
  const cleanCode = decodeURIComponent(code)
  const [order, shop] = await Promise.all([getMyOrder(cleanCode), getStoreSettings()])
  if (!order) notFound()

  const addressChanges = await getAddressChanges(order.id)
  const w = returnWindow(order.history, shop.returnWindowDays, new Date(), order.items)
  return (
    <MyOrderView
      order={order}
      shop={shop}
      addressRequest={addressChanges[0] ?? null}
      addressRequestsUsed={addressChanges.length}
      win={{ ...w, days: effectiveReturnDays(shop.returnWindowDays, order.items) }}
    />
  )
}
