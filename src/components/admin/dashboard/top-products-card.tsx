"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { SelectField } from "@/components/form"
import { DashboardCard } from "@/components/admin/dashboard/dashboard-card"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import { ProductImage } from "@/components/store/product-image"
import type { TopProduct } from "@/features/orders/admin-queries"
import { formatPrice } from "@/lib/format"
import styles from "./top-products-card.module.css"

type SortKey = "revenue" | "quantity"
type Limit = 5 | 10 | 20

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "revenue", label: "Revenue" },
  { value: "quantity", label: "Units sold" },
]
const LIMIT_OPTIONS: Limit[] = [5, 10, 20]

/** Best sellers for the dashboard range. The server sends a pool of up to 20 (net of returns); ranking and the Top N cut happen here so filter changes are instant. */
export function TopProductsCard({ products }: { products: TopProduct[] }) {
  const [sort, setSort] = useState<SortKey>("revenue")
  const [limit, setLimit] = useState<Limit>(5)

  const ranked = useMemo(() => {
    const other: SortKey = sort === "revenue" ? "quantity" : "revenue"
    return [...products]
      .sort((a, b) => b[sort] - a[sort] || b[other] - a[other] || a.name.localeCompare(b.name))
      .slice(0, limit)
  }, [products, sort, limit])

  const subtitle = sort === "revenue" ? "By verified revenue" : "By units sold"

  return (
    <DashboardCard title="Top products" subtitle={subtitle} className={styles.topCard}>
      {products.length === 0 ? (
        <p className={styles.emptyState}>Your best sellers show up here once you get paid orders.</p>
      ) : (
        <>
          <div className={styles.filterBar}>
            <SegmentedTabs layout="inline" size="sm" ariaLabel="Rank products by" value={sort} onChange={setSort} items={SORT_OPTIONS} />
            <SelectField
              label="Number of products"
              hideLabel
              noErrorSpace
              value={String(limit)}
              options={LIMIT_OPTIONS.map((n) => ({ value: String(n), label: `Top ${n}` }))}
              onValueChange={(next) => setLimit(Number(next) as Limit)}
              containerClassName={styles.limitSelect}
              className={styles.limitTrigger}
            />
          </div>
          <ol className={styles.productList}>
            {ranked.map((p, i) => (
              <li key={p.productId}>
                <Link href={`/admin/products/${p.productId}`} className={styles.productRow}>
                <span className={styles.rankNum}>{i + 1}</span>
                <span className={styles.thumb}>
                  <ProductImage src={p.image} alt={p.name} sizes="40px" />
                </span>
                <div className={styles.meta}>
                  <p className={styles.name}>{p.name}</p>
                  <p className={styles.secondary}>{sort === "revenue" ? `${p.quantity} sold` : formatPrice(p.revenue)}</p>
                </div>
                <p className={styles.primary}>{sort === "revenue" ? formatPrice(p.revenue) : `${p.quantity} sold`}</p>
                </Link>
              </li>
            ))}
          </ol>
        </>
      )}
    </DashboardCard>
  )
}
