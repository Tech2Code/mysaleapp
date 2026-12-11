"use client"

import { ChevronRightIcon } from "lucide-react"
import Link from "next/link"
import { OrderItemThumbs } from "@/components/shared/order-item-thumbs"
import { OrderStatusBadge } from "@/components/shared/order-status-badge"
import { useStoreSettings } from "@/components/store/store-settings-provider"
import { describeHours, formatDeadline, paymentDeadline } from "@/features/orders/deadline"
import { isAwaitingPayment, type Order } from "@/features/orders/types"
import { formatDate, formatPrice } from "@/lib/format"
import styles from "./account.module.css"

export function MyOrderCard({ o }: { o: Order }) {
  const shop = useStoreSettings()
  return (
    <Link
      href={`/account/orders/${o.orderCode}`}
      className={styles.myOrderCard}
    >
      <div className={styles.orderCardHead}>
        <div className={styles.orderCardId}>
          <span className={styles.orderCodeMono}>{o.orderCode}</span>
          <span className={styles.orderDateNote}>{formatDate(o.createdAt)}</span>
        </div>
        <span className={styles.orderTotalAmount}>{formatPrice(o.total)}</span>
      </div>
      <div className={styles.orderCardBody}>
        <OrderItemThumbs items={o.items} size="md" />
        <p className={styles.orderItemsTrunc}>
          {o.items.map((i) => `${i.name} × ${i.quantity}`).join(", ")}
        </p>
      </div>
      {o.returnStage?.badge && o.returnStage.active && (
        <p className={styles.returnStageNote}>{o.returnStage.customerDetail}</p>
      )}
      {isAwaitingPayment(o) && shop.unpaidOrderExpiryHours > 0 && (
        <p className={styles.deadlineWarning}>
          {shop.paymentMode === "gateway"
            ? `Complete payment by ${formatDeadline(paymentDeadline(o.createdAt, shop.unpaidOrderExpiryHours, o.updatedAt)!)} · unpaid orders are cancelled automatically after ${describeHours(shop.unpaidOrderExpiryHours)}`
            : o.paymentStatus === "failed"
              ? `Update UTR by ${formatDeadline(paymentDeadline(o.createdAt, shop.unpaidOrderExpiryHours, o.updatedAt)!)} · orders with a rejected payment are cancelled automatically after ${describeHours(shop.unpaidOrderExpiryHours)}`
              : `Submit UTR by ${formatDeadline(paymentDeadline(o.createdAt, shop.unpaidOrderExpiryHours, o.updatedAt)!)} · unpaid orders are cancelled automatically after ${describeHours(shop.unpaidOrderExpiryHours)}`}
        </p>
      )}
      <div className={styles.orderCardFoot}>
        <OrderStatusBadge status={o.status} returnStage={o.returnStage} paymentStatus={o.paymentStatus} audience="customer" />
        <span className={styles.viewDetailsHint} aria-hidden="true">
          View details <ChevronRightIcon className={styles.viewDetailsIcon} />
        </span>
      </div>
    </Link>
  )
}
