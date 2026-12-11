import { formatDate, formatPrice } from "@/lib/format"
import styles from "./price-chart.module.css"

export type PricePoint = { at: string; price: number }

/**
 * Step chart of a price over time (the price holds until the next change). Points may come in any order.
 * The line is a stretched SVG (0-100 units); dots and value labels are HTML at the same percentages, so text and
 * circles never distort and the chart fills whatever width it is given (phone product page or wide admin card).
 */
export function PriceChart({ points, now }: { points: PricePoint[]; now: number }) {
  const pts = points.map((p) => ({ t: new Date(p.at).getTime(), price: p.price })).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t)
  if (pts.length === 0) return null

  const t0 = pts[0].t
  const t1 = Math.max(now, pts[pts.length - 1].t)
  const prices = pts.map((p) => p.price)
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * 100)
  // A flat price sits mid-chart instead of on the edge.
  const y = (v: number) => (hi === lo ? 50 : (1 - (v - lo) / (hi - lo)) * 100)

  let d = `M${x(pts[0].t).toFixed(2)} ${y(pts[0].price).toFixed(2)}`
  for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].t).toFixed(2)} V${y(pts[i].price).toFixed(2)}`
  d += ` H100`

  // Label only the first, last, lowest and highest points; every dot still has a tooltip.
  const labelled = new Set([0, pts.length - 1, prices.indexOf(lo), prices.indexOf(hi)])
  const last = pts[pts.length - 1]
  const label = `Price history from ${formatDate(t0)} to ${formatDate(t1)}: lowest ${formatPrice(lo)}, highest ${formatPrice(hi)}, now ${formatPrice(last.price)}`

  return (
    <figure className={styles.chartBox} aria-label={label}>
      <div className={styles.chartPlot} aria-hidden>
        <div className={styles.chartArea}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.chartSvg}>
          <path d={`${d} V100 H0 Z`} className={styles.chartFill} />
          <path d={d} className={styles.chartLine} vectorEffect="non-scaling-stroke" />
        </svg>
        {pts.map((p, i) => (
          <span key={`${p.t}-${i}`} className={styles.chartDot} style={{ left: `${x(p.t)}%`, top: `${y(p.price)}%` }} title={`${formatDate(p.t)}: ${formatPrice(p.price)}`}>
            {labelled.has(i) && <span className={styles.chartValue}>{formatPrice(p.price)}</span>}
          </span>
        ))}
        </div>
      </div>
      <figcaption className={styles.chartAxis}>
        <span>{formatDate(t0)}</span>
        <span>{formatDate(t1)}</span>
      </figcaption>
    </figure>
  )
}
