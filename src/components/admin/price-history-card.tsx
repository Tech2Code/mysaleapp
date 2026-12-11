import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react"
import { PriceChart } from "@/components/shared/price-chart"
import type { PriceHistoryEntry } from "@/features/products/admin-queries"
import { formatDate, formatPrice } from "@/lib/format"
import styles from "./price-history-card.module.css"

const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })

type Change = { tone: "down" | "up" | "flat"; text: string }

/** What changed versus the older entry. Price wins; otherwise MRP; otherwise it was a variant-level edit. */
function describeChange(e: PriceHistoryEntry, prev: PriceHistoryEntry | undefined): Change {
  if (!prev) return { tone: "flat", text: "Initial price" }
  const diff = e.price - prev.price
  if (diff !== 0) {
    const pct = prev.price > 0 ? Math.round((Math.abs(diff) / prev.price) * 100) : 0
    return { tone: diff < 0 ? "down" : "up", text: `${formatPrice(Math.abs(diff))}${pct > 0 ? ` (${pct}%)` : ""}` }
  }
  const mrpDiff = (e.compareAtPrice ?? 0) - (prev.compareAtPrice ?? 0)
  if (mrpDiff !== 0) return { tone: "flat", text: `MRP ${mrpDiff < 0 ? "−" : "+"}${formatPrice(Math.abs(mrpDiff))}` }
  return { tone: "flat", text: "Variant update" }
}

/** Admin-only price log for one product: summary numbers, a chart and a change-by-change timeline (newest first). */
export function PriceHistoryCard({ entries, now }: { entries: PriceHistoryEntry[]; now: number }) {
  if (entries.length === 0) return null
  const prices = entries.map((e) => e.price)
  const stats = [
    { label: "Current", value: formatPrice(entries[0].price) },
    { label: "Lowest", value: formatPrice(Math.min(...prices)) },
    { label: "Highest", value: formatPrice(Math.max(...prices)) },
    { label: "Changes", value: String(Math.max(0, entries.length - 1)) },
  ]

  return (
    <section className={`adminCard ${styles.historyCard}`} aria-labelledby="priceHistoryTitle">
      <header className={styles.historyHead}>
        <h2 id="priceHistoryTitle" className={styles.historyTitle}>Price history</h2>
        <p className={styles.historyHint}>Every change to the price, MRP or a variant price. Only admins can see this.</p>
      </header>
      <dl className={styles.statRow}>
        {stats.map((s) => (
          <div key={s.label} className={styles.statItem}>
            <dt className={styles.statLabel}>{s.label}</dt>
            <dd className={styles.statValue}>{s.value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.historyLayout}>
        <div className={styles.chartPanel}>
          <PriceChart points={entries.map((e) => ({ at: e.changedAt, price: e.price }))} now={now} />
        </div>
        <ol className={styles.timeline}>
          {entries.map((e, i) => {
            const change = describeChange(e, entries[i + 1])
            const Icon = change.tone === "down" ? ArrowDownRightIcon : change.tone === "up" ? ArrowUpRightIcon : MinusIcon
            return (
              <li key={e.id} className={styles.timelineRow}>
                <div className={styles.rowWhen}>
                  <span className={styles.whenDate}>{formatDate(e.changedAt)}</span>
                  <span className={styles.whenTime}>{timeFmt.format(new Date(e.changedAt))}</span>
                </div>
                <div className={styles.rowPrice}>
                  <span className={styles.priceNow}>{formatPrice(e.price)}</span>
                  {e.compareAtPrice != null && e.compareAtPrice > e.price && <span className={styles.priceMrp}>{formatPrice(e.compareAtPrice)}</span>}
                  {e.variants.length > 0 && (
                    <span className={styles.variantList}>{e.variants.map((v) => `${v.label} ${formatPrice(v.price)}`).join(" · ")}</span>
                  )}
                </div>
                <span className={`${styles.changePill} ${styles[change.tone]}`}>
                  <Icon className={styles.changeIcon} aria-hidden />
                  {change.text}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}
