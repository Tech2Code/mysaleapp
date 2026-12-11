"use client"

import { Loader2Icon, RefreshCwIcon } from "lucide-react"
import { useCallback, useState } from "react"
import { Button } from "@/components/ui/button"
import { useLoadMoreSentinel } from "@/hooks/use-load-more-sentinel"
import { loadMoreMyOrders } from "@/features/orders/actions"
import type { MyOrdersFilters } from "@/features/orders/my-orders-filters"
import type { Order } from "@/features/orders/types"
import styles from "./customer-orders-filter.module.css"
import { MyOrderCard } from "./my-order-card"

/**
 * The customer's orders of one filter set. The server rendered page 1; the next pages are fetched (server action) while the
 * reader scrolls. The parent keys this by the filters, so a new filter always starts again from page 1.
 */
export function MyOrdersList({ initialOrders, total, filters }: { initialOrders: Order[]; total: number; filters: Pick<MyOrdersFilters, "period" | "status" | "q"> }) {
  const [orders, setOrders] = useState(initialOrders)
  const [totalCount, setTotalCount] = useState(total)
  const [nextPage, setNextPage] = useState(2)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hasMore = orders.length < totalCount

  const loadNext = useCallback(async () => {
    setLoading(true)
    setError(null)
    const res = await loadMoreMyOrders({ ...filters, page: nextPage }).catch(() => null)
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.error : "Could not load more orders. Please try again.")
    } else {
      // an order placed while scrolling shifts the pages: never show one twice
      setOrders((prev) => {
        const seen = new Set(prev.map((o) => o.id))
        return [...prev, ...res.data.orders.filter((o) => !seen.has(o.id))]
      })
      // an empty page while the total says there is more (rows changed meanwhile): stop, never loop
      setTotalCount(res.data.orders.length === 0 ? orders.length : res.data.total)
      setNextPage((p) => p + 1)
    }
    setLoading(false)
  }, [filters, nextPage, orders.length])

  const sentinelRef = useLoadMoreSentinel(hasMore && !error && !loading, orders.length, () => void loadNext())

  return (
    <>
      <ul className={styles.ordersList}>
        {orders.map((o) => (
          <li key={o.id}>
            <MyOrderCard o={o} />
          </li>
        ))}
      </ul>
      {hasMore && !error && <div ref={sentinelRef} className={styles.listSentinel} aria-hidden="true" />}
      {loading && (
        <p className={styles.listFooter} role="status">
          <Loader2Icon className={styles.listSpinner} aria-hidden="true" /> Loading more orders…
        </p>
      )}
      {error && (
        <div className={styles.listFooter} role="alert">
          <span>{error}</span>
          <Button type="button" variant="outline" size="sm" className={styles.loadMoreBtn} onClick={() => void loadNext()}>
            <RefreshCwIcon className={styles.listIcon} aria-hidden="true" /> Try again
          </Button>
        </div>
      )}
    </>
  )
}
