"use client"

import { AlertTriangleIcon, ChevronRightIcon, ClockIcon, ShieldCheckIcon, UserIcon, ZapIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { OrderItemThumbs } from "@/components/shared/order-item-thumbs"
import { OrderStatusBadge } from "@/components/shared/order-status-badge"
import { PaymentBadge } from "@/components/shared/payment-badge"
import { StatusBadge } from "@/components/shared/status-badge"
import { adminActionNeeded, formatWaiting } from "@/features/orders/action-needed"
import { readSeenOrders, writeSeenOrders } from "@/features/orders/seen-orders"
import type { Order } from "@/features/orders/types"
import { formatDateTime, formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./admin-orders.module.css"

type ActorTag = { label: string; kind: "admin" | "customer" | "system" }

/** Compact actor indicator for admin list rows: who cancelled, rejected, or opened a return/exchange. */
function getStatusActorTag(o: Order): ActorTag | null {
  if (o.status === "cancelled") {
    if (o.cancellation?.by === "admin") return { label: "Cancelled by admin", kind: "admin" }
    if (o.cancellation?.by === "customer") return { label: "Cancelled by customer", kind: "customer" }
    if (o.cancellation?.by === "system") return { label: "Auto-cancelled", kind: "system" }
    return null
  }
  if (o.status === "delivered" && o.returnStage) {
    if (o.returnStage.key === "rejected") return { label: "Rejected by admin", kind: "admin" }
    if (o.returnStage.key === "withdrawn") return { label: "Return cancelled by customer", kind: "customer" }
    if (o.returnStage.directReturn) return { label: "Return recorded by admin", kind: "admin" }
    return o.returnStage.requestedBy === "admin"
      ? { label: "Requested by admin", kind: "admin" }
      : { label: "Requested by customer", kind: "customer" }
  }
  return null
}

function ActorMetaLine({ tag }: { tag: ActorTag | null }) {
  if (!tag) return null
  const Icon = tag.kind === "admin" ? ShieldCheckIcon : tag.kind === "system" ? ClockIcon : UserIcon
  return (
    <div className={styles.actorMetaLine}>
      <Icon
        aria-hidden
        className={cn(
          styles.actorMetaIcon,
          tag.kind === "admin"
            ? styles.actorMetaIconAdmin
            : tag.kind === "system"
              ? styles.actorMetaIconSystem
              : styles.actorMetaIconCustomer
        )}
      />
      <span>{tag.label}</span>
    </div>
  )
}

/**
 * Small "what to do" tag: "Confirm order · 17h". The number is how long the order has been in its current
 * state without you acting (since its last status change). Amber after a day, red after three.
 */
function ActionChip({ order, now }: { order: Order; now: number | null }) {
  const action = adminActionNeeded(order, now)
  if (!action) return null
  const Icon = action.urgency === "urgent" ? AlertTriangleIcon : action.urgency === "warn" ? ClockIcon : ZapIcon
  const waiting = action.ageHours !== null && action.ageHours >= 1 ? formatWaiting(action.ageHours) : null
  return (
    <>
      <span
        className={cn(styles.actionChip, action.urgency === "warn" && styles.actionChipWarn, action.urgency === "urgent" && styles.actionChipUrgent)}
        title={waiting ? `${action.hint} (No action for ${waiting}${action.urgency === "urgent" ? ", overdue" : ""}.)` : action.hint}
      >
        <Icon aria-hidden className={styles.actionChipIcon} />
        {action.label}
        {waiting && <span aria-hidden> · {waiting}</span>}
        {waiting && <span className={styles.srOnly}>, no action for {waiting}{action.urgency === "urgent" ? ", overdue" : ""}</span>}
      </span>
      {/* Touch screens have no hover tooltip, so the hint is shown as a line under the chip there (CSS) */}
      <span className={styles.actionChipHint}>{action.hint}</span>
    </>
  )
}

/**
 * The admin orders LIST: one row per order (photo, order + customer, status stack, total). Used by the page,
 * by loading.tsx (placeholder rows) and while the filters reload. More rows are appended by OrdersInfiniteList as you scroll.
 */
export function OrdersTable({
  orders,
  total,
  page = 1,
  pageSize = 20,
}: {
  orders: Order[]
  total?: number
  page?: number
  pageSize?: number
}) {
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  // client clock for the waiting time: set after mount, never read while rendering
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate the client clock after mount
    setNow(Date.now())
    const syncSeen = () => setSeenIds(readSeenOrders())
    syncSeen()
    window.addEventListener("focus", syncSeen)
    window.addEventListener("storage", syncSeen)
    return () => {
      window.removeEventListener("focus", syncSeen)
      window.removeEventListener("storage", syncSeen)
    }
  }, [])

  const markSeen = (orderId: string) => {
    setSeenIds((prev) => {
      if (prev.has(orderId)) return prev
      const next = new Set(prev)
      next.add(orderId)
      writeSeenOrders(next)
      return next
    })
  }

  const isNewOrder = (o: Order) => o.status === "pending" && !seenIds.has(o.id)

  if (orders.length === 0) {
    return (
      <div className={cn("adminCard", styles.emptyCard)}>
        <p className={styles.emptyText}>No orders match these filters.</p>
      </div>
    )
  }

  return (
    <div className={styles.ordersTableRoot}>
      <p className={styles.listSummary}>
        {total && total > orders.length
          ? `Showing ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + orders.length} of ${total} orders`
          : `Showing ${orders.length} order${orders.length === 1 ? "" : "s"}`}
      </p>
      <div role="table" aria-label="Orders" className={styles.orderList}>
        {/* column names (desktop): the same grid as every row below */}
        <div role="row" className={styles.orderListHead}>
          <span role="columnheader">Order</span>
          <span role="columnheader">Customer</span>
          <span role="columnheader">Products</span>
          <span role="columnheader">Status &amp; Updated</span>
          <span role="columnheader" className={styles.colPayment}>Payment</span>
          <span role="columnheader" className={styles.colCenter}>Total</span>
          <span role="columnheader" className={cn(styles.colRight, styles.colPlaced)}>Placed</span>
        </div>
        <div role="rowgroup" className={styles.orderRows}>
          {orders.map((o) => {
            const isNew = isNewOrder(o)
            return (
              <article key={o.id} role="row" className={cn(styles.orderRow, isNew && styles.orderRowNew)}>
                <div role="cell" className={styles.cellOrder}>
                  <div className={styles.orderRowCodeLine}>
                    <Link
                      href={`/admin/orders/${encodeURIComponent(o.orderCode)}`}
                      onClick={() => markSeen(o.id)}
                      className={styles.orderRowLink}
                    >
                      {o.orderCode}
                    </Link>
                    {isNew && (
                      <span className={styles.newBadge} title="New order: open to review">
                        <span className={styles.pulseDot} aria-hidden />
                        New
                      </span>
                    )}
                  </div>
                  <span className={cn(styles.orderRowMeta, styles.placedInline)}>Placed {formatDateTime(o.createdAt)}</span>
                </div>

                <div role="cell" className={styles.cellCustomer}>
                  <div className={styles.orderRowCustomer}>{o.customerName}</div>
                  <div className={styles.orderRowMeta}>
                    {o.phone} · {o.city}
                  </div>
                </div>

                <div role="cell" className={styles.cellProducts}>
                  {/* its own link: the photo box is positioned, so it paints above the row's stretched-link overlay and swallowed the click */}
                  <Link
                    href={`/admin/orders/${encodeURIComponent(o.orderCode)}`}
                    onClick={() => markSeen(o.id)}
                    tabIndex={-1}
                    aria-hidden="true"
                    className={styles.thumbLink}
                  >
                    <OrderItemThumbs items={o.items} size="md" />
                  </Link>
                </div>

                {/* one under the other: the status, then who did it ("Cancelled by customer"), then the to-do, then the update time */}
                <div role="cell" className={styles.cellStatus}>
                  {o.status === "pending" && !o.returnStage ? (
                    <StatusBadge status="pending" className={styles.compactBadge} />
                  ) : (
                    <OrderStatusBadge status={o.status} returnStage={o.returnStage} paymentStatus={o.paymentStatus} audience="admin" className={styles.compactBadge} />
                  )}
                  <ActorMetaLine tag={getStatusActorTag(o)} />
                  {/* tablet width has no Payment column: the payment sits in this stack instead */}
                  <span className={styles.payInStatus}>
                    <PaymentBadge audience="admin" status={o.paymentStatus} orderStatus={o.status} refundedAmount={o.refundedAmount} paidAmount={o.paymentAmount ?? o.total} className={styles.compactBadge} />
                  </span>
                  <ActionChip order={o} now={now} />
                  <span className={styles.orderRowMeta}>Updated {formatDateTime(o.updatedAt)}</span>
                </div>

                <div role="cell" className={styles.cellPayment}>
                  <PaymentBadge audience="admin" status={o.paymentStatus} orderStatus={o.status} refundedAmount={o.refundedAmount} paidAmount={o.paymentAmount ?? o.total} className={styles.compactBadge} />
                </div>

                <div role="cell" className={styles.cellTotal}>
                  <span className={cn(styles.orderRowAmount, styles.colCenter)}>{formatPrice(o.total)}</span>
                  {/* phones have no over: say the card opens the order */}
                  <span className={styles.viewHint} aria-hidden="true">
                    <ChevronRightIcon className={styles.viewHintIcon} />
                  </span>
                </div>

                <div role="cell" className={styles.cellPlaced}>
                  {formatDateTime(o.createdAt)}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}
