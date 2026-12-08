import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"
import { AdminOrderView } from "@/components/admin/order-view"
import { getAddressChanges } from "@/features/orders/address-change-queries"
import { getOrderById } from "@/features/orders/admin-queries"
import { paymentDeadline, submittedDeadline } from "@/features/orders/deadline"
import { isAwaitingPayment } from "@/features/orders/types"
import { getOrderRevertHistory } from "@/features/security/audit"
import { getStoreSettings } from "@/features/settings/queries"
import Loading from "./loading"

export const metadata: Metadata = { title: "Order details" }

export default function AdminOrderPage({ params }: PageProps<"/admin/orders/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminOrderDetails params={params} />
    </Suspense>
  )
}

async function AdminOrderDetails({ params }: Pick<PageProps<"/admin/orders/[id]">, "params">) {
  const { id } = await params
  await connection()
  const [order, shop] = await Promise.all([getOrderById(id), getStoreSettings()])
  if (!order) notFound()
  const [addressChanges, reverts] = await Promise.all([getAddressChanges(order.id), getOrderRevertHistory(order.id)])
  const autoCancelAt = isAwaitingPayment(order)
    ? paymentDeadline(order.createdAt, shop.unpaidOrderExpiryHours, order.updatedAt)
    : order.status === "pending" && order.paymentStatus === "submitted"
      ? submittedDeadline(order.paymentWindowStartedAt ?? order.paymentSubmittedAt, shop.unpaidOrderExpiryHours)
      : null

  return <AdminOrderView order={order} autoCancelAt={autoCancelAt} addressChanges={addressChanges} reverts={reverts} />
}
