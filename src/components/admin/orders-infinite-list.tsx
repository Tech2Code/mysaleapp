"use client"

import { ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { OrdersTable } from "@/components/admin/orders-table"
import { Button } from "@/components/ui/button"
import { loadMoreOrders } from "@/features/orders/admin-actions"
import type { Order } from "@/features/orders/types"
import styles from "./admin-orders.module.css"

type ListFilters = { status?: string; payment?: string; view?: string; q?: string; year?: string; month?: string }

/**
 * The admin orders list. The server renders page 1; the next pages are fetched (server action) when the
 * reader scrolls near the bottom, so a long history never loads in one go. The parent gives this component a
 * `key` that changes with the filters, so a new filter always starts again from page 1.
 */
export function OrdersInfiniteList({
  initialOrders,
  total,
  pageSize,
  filters,
}: {
  initialOrders: Order[]
  total: number
  pageSize: number
  filters: ListFilters
}) {
  const [orders, setOrders] = useState(initialOrders)
  const [totalCount, setTotalCount] = useState(total)
  const [nextPage, setNextPage] = useState(2)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const hasMore = orders.length < totalCount

  const loadNext = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setLoading(true)
    setError(null)
    const res = await loadMoreOrders({ filters, page: nextPage }).catch(() => null)
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.error : "Could not load more orders. Please try again.")
    } else {
      setOrders((prev) => {
        const seen = new Set(prev.map((o) => o.id))
        // an order placed while scrolling shifts the pages: never show one twice
        return [...prev, ...res.data.orders.filter((o) => !seen.has(o.id))]
      })
      // an empty page while the total says there is more (rows changed meanwhile): stop, never loop
      setTotalCount(res.data.orders.length === 0 ? orders.length : res.data.total)
      setNextPage((p) => p + 1)
    }
    setLoading(false)
    busyRef.current = false
  }, [filters, nextPage, orders.length])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasMore || error) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadNext()
      },
      { rootMargin: "480px 0px" }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, error, loadNext])

  return (
    <div>
      <OrdersTable orders={orders} total={totalCount} page={1} pageSize={Math.max(orders.length, 1)} />
      {orders.length > 0 && (
        <div className={styles.listFooter} aria-live="polite">
          {error ? (
            <div className={styles.listFooterError} role="alert">
              <span>{error}</span>
              <Button type="button" variant="outline" size="sm" className={styles.pillBtn} onClick={() => void loadNext()}>
                <RefreshCwIcon className={styles.iconSm} aria-hidden /> Try again
              </Button>
            </div>
          ) : hasMore ? (
            <>
              <div ref={sentinelRef} className={styles.listSentinel} aria-hidden />
              <span className={styles.listFooterText}>
                {loading ? <Loader2Icon className={styles.listSpinner} aria-hidden /> : null}
                {loading ? "Loading more orders…" : `Showing ${orders.length} of ${totalCount}. Scroll for more.`}
              </span>
              {!loading && (
                <Button type="button" variant="outline" size="sm" className={styles.pillBtn} onClick={() => void loadNext()}>
                  <ChevronDownIcon className={styles.iconSm} aria-hidden /> Load more
                </Button>
              )}
            </>
          ) : (
            <span className={styles.listFooterText}>{orders.length > pageSize ? `You have reached the end: ${totalCount} orders.` : null}</span>
          )}
        </div>
      )}
    </div>
  )
}
