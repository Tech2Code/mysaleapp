"use client"

import { useEffect, useState } from "react"
import { PriceChart } from "@/components/shared/price-chart"
import { getPublicPriceHistory, type PublicPricePoint } from "@/features/products/price-history-actions"
import { formatPrice } from "@/lib/format"
import { useSelectedVariantId } from "./product-actions"
import styles from "./product-price-history.module.css"

const DAY_MS = 86_400_000

type Loaded = { key: string; points: PublicPricePoint[]; now: number } | "error"

/** Lowest selling price over the last 30 days, counting the price already in force when the window began. */
function lowestLast30(points: PublicPricePoint[], now: number): number | null {
  const since = now - 30 * DAY_MS
  const sorted = [...points].sort((a, b) => +new Date(a.at) - +new Date(b.at))
  const inForce = [...sorted].reverse().find((p) => +new Date(p.at) <= since)
  const prices = [...(inForce ? [inForce] : []), ...sorted.filter((p) => +new Date(p.at) > since)].map((p) => p.price)
  return prices.length ? Math.min(...prices) : null
}

/** Collapsed "Price history" on the product page; loads (and reloads per variant) only once opened. */
export function ProductPriceHistory({ productId }: { productId: string }) {
  const variantId = useSelectedVariantId()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Loaded | null>(null)
  const key = `${productId}:${variantId}`

  useEffect(() => {
    if (!open) return
    let cancelled = false
    getPublicPriceHistory({ productId, variantId: variantId || undefined })
      .then((res) => { if (!cancelled) setData(res.ok ? { key, points: res.data, now: Date.now() } : "error") })
      .catch(() => { if (!cancelled) setData("error") })
    return () => { cancelled = true }
  }, [open, productId, variantId, key])

  const ready = data && data !== "error" && data.key === key ? data : null
  const low = ready ? lowestLast30(ready.points, ready.now) : null

  return (
    <details className={styles.historyBox} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.historySummary}>Price history</summary>
      <div className={styles.historyBody}>
        {data === "error" ? (
          <p className={styles.historyNote}>Could not load the price history right now.</p>
        ) : !ready ? (
          <p className={styles.historyNote}>Loading…</p>
        ) : ready.points.length === 0 ? (
          <p className={styles.historyNote}>No price history yet.</p>
        ) : (
          <>
            {low != null && <p className={styles.historyLow}>Lowest in the last 30 days: <strong>{formatPrice(low)}</strong></p>}
            <PriceChart points={ready.points} now={ready.now} />
          </>
        )}
      </div>
    </details>
  )
}
