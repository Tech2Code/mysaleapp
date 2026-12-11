"use client"

import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { getNewOrderIds } from "@/features/orders/admin-actions"
import { readSeenOrders, SEEN_ORDERS_EVENT } from "@/features/orders/seen-orders"
import { cn } from "@/lib/utils"
import styles from "./admin-core.module.css"

const REFRESH_MS = 45_000

/**
 * "New orders" count on the Orders menu item (sidebar, top bar menu, phone tabs): orders still pending that this
 * admin has not opened yet. Opening an order lowers it, a fresh order raises it (and pulses), so the number means
 * "something new arrived", not "work is waiting" (that lives in the Orders page's "Needs action" tab).
 * The admin layout stays mounted between pages, so it re-checks on page change, tab focus and every 45s while visible.
 */
export function OrdersBadge() {
  const pathname = usePathname()
  const [pendingIds, setPendingIds] = useState<string[]>([])
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const [pulse, setPulse] = useState(false)
  const lastCountRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    const syncSeen = () => setSeen(readSeenOrders())
    let lastRun = 0
    const refresh = async () => {
      if (document.visibilityState !== "visible") return
      // focus and visibilitychange both fire when a tab is switched back to: one check per 10s is plenty
      if (Date.now() - lastRun < 10_000) return
      lastRun = Date.now()
      const ids = await getNewOrderIds().catch(() => null)
      if (cancelled || ids === null) return
      setPendingIds(ids)
      syncSeen()
    }
    syncSeen()
    void refresh()
    const timer = window.setInterval(refresh, REFRESH_MS)
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    window.addEventListener("storage", syncSeen)
    window.addEventListener(SEEN_ORDERS_EVENT, syncSeen)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
      window.removeEventListener("storage", syncSeen)
      window.removeEventListener(SEEN_ORDERS_EVENT, syncSeen)
    }
  }, [pathname])

  const count = pendingIds.filter((id) => !seen.has(id)).length
  useEffect(() => {
    // pulse only when MORE new orders than before arrive, not when the admin opens one
    if (count > lastCountRef.current && lastCountRef.current >= 0) setPulse(true)
    lastCountRef.current = count
  }, [count])

  if (count <= 0) return null
  const label = `${count} new order${count === 1 ? "" : "s"}`
  return (
    <span className={cn(styles.ordersBadge, pulse && styles.ordersBadgePulse)} title={label} onAnimationEnd={() => setPulse(false)}>
      {count > 99 ? "99+" : count}
      <span className={styles.srOnly}> {label}</span>
    </span>
  )
}
