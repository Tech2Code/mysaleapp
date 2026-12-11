"use client"

import { BellRingIcon, ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { ProductFlagSwitch, ProductRowActions } from "@/components/admin/product-row-actions"
import { ProductImage } from "@/components/store/product-image"
import { Button } from "@/components/ui/button"
import { loadMoreAdminProducts } from "@/features/products/actions"
import type { AdminProductFilters } from "@/features/products/admin-filters"
import type { AdminProductRow } from "@/features/products/types"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./admin-views.module.css"

/**
 * The admin Products list (tiles or table). The server renders page 1; the next pages are fetched (server action)
 * when the reader scrolls near the bottom, so a big catalogue never loads in one go. The parent gives this component
 * a `key` that changes with the filters, so a new filter always starts again from page 1.
 */
export function ProductsInfiniteList({
  initialProducts,
  total,
  filters,
  viewMode,
  waitingByProduct,
}: {
  initialProducts: AdminProductRow[]
  total: number
  filters: AdminProductFilters
  viewMode: "tiles" | "table"
  waitingByProduct: Map<string, number>
}) {
  const [products, setProducts] = useState(initialProducts)
  const [totalCount, setTotalCount] = useState(total)
  const [nextPage, setNextPage] = useState(2)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [prevInitial, setPrevInitial] = useState(initialProducts)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const [generation, setGeneration] = useState(0) // bumped on every reset so a load in flight for the old list is ignored
  const latestGenerationRef = useRef(0)
  useEffect(() => { latestGenerationRef.current = generation }, [generation])
  const hasMore = products.length < totalCount

  // After router.refresh() (a toggle, an edit) the server sends page 1 again. Same total: patch the loaded rows in
  // place so the reader keeps their pages and scroll position. Different total (add, delete, a row left the filter): start over.
  if (initialProducts !== prevInitial) {
    setPrevInitial(initialProducts)
    if (total === totalCount) {
      const fresh = new Map(initialProducts.map((p) => [p.id, p]))
      setProducts((prev) => prev.map((p) => fresh.get(p.id) ?? p))
    } else {
      setGeneration((g) => g + 1)
      setProducts(initialProducts)
      setTotalCount(total)
      setNextPage(2)
      setError(null)
    }
  }

  const loadNext = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setLoading(true)
    setError(null)
    const startedIn = generation
    const res = await loadMoreAdminProducts({ ...filters, page: nextPage }).catch(() => null)
    if (startedIn !== latestGenerationRef.current) {
      busyRef.current = false
      setLoading(false)
      return
    }
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.error : "Could not load more products. Please try again.")
    } else {
      setProducts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        // a product added while scrolling shifts the pages: never show one twice
        return [...prev, ...res.data.products.filter((p) => !seen.has(p.id))]
      })
      // an empty page while the total says there is more (rows changed meanwhile): stop, never loop
      setTotalCount(res.data.products.length === 0 ? products.length : res.data.total)
      setNextPage((p) => p + 1)
    }
    setLoading(false)
    busyRef.current = false
  }, [filters, nextPage, products.length, generation])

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
      {viewMode === "tiles" ? (
        <div className={styles.tilesGrid}>
          {products.map((p) => (
            <div key={p.id} className={cn("adminCardInteractive", styles.productTile)}>
              <div className={styles.tileBody}>
                <div className={styles.tileImageWrap}>
                  <ProductImage src={p.image} alt={p.name} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" />
                  <div className={styles.stockBadgeWrap}>
                    {(waitingByProduct.get(p.id) ?? 0) > 0 && (
                      <span className={styles.waitingAlertBadge} title={`${waitingByProduct.get(p.id)} waiting for restock`}>
                        <BellRingIcon className={styles.iconXs} aria-hidden /> {waitingByProduct.get(p.id)}
                      </span>
                    )}
                    <span className={cn(styles.stockBadge, p.stock === 0 ? styles.stockBadgeOut : p.stock <= 5 ? styles.stockBadgeLow : styles.stockBadgeNormal)}>
                      {p.stock === 0 ? "Sold out" : `${p.stock} in stock`}
                    </span>
                  </div>
                </div>

                <div className={styles.tileMeta}>
                  <div className={styles.tileMetaHeader}>
                    <span className={styles.tileCategory}>{p.categoryName ?? "Uncategorized"}</span>
                    <span className={styles.tilePrice}>{formatPrice(p.price)}</span>
                  </div>
                  <Link href={`/admin/products/${encodeURIComponent(p.slug)}`} className={styles.tileTitleLink}>
                    {p.name}
                  </Link>
                </div>
              </div>

              <div className={styles.tileFooter}>
                <div className={styles.tileSwitches}>
                  <div className={styles.switchItem} title="Store visibility">
                    <ProductFlagSwitch productId={p.id} flag="isActive" value={p.isActive} label={`Show ${p.name} in store`} />
                    <span className={styles.switchLabel}>Active</span>
                  </div>
                  <div className={styles.switchItem} title="Home page feature">
                    <ProductFlagSwitch productId={p.id} flag="isFeatured" value={p.isFeatured} label={`Feature ${p.name} on home page`} />
                    <span className={styles.switchLabel}>Featured</span>
                  </div>
                </div>
                <ProductRowActions productId={p.id} productSlug={p.slug} name={p.name} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.productListRoot}>
          {/* An ARIA table built from a CSS grid (like the admin orders list), not a <table>: it scrolls with the page, so no table scroll box can ever wrap it */}
          <div role="table" aria-label="Products" aria-rowcount={totalCount + 1} className={styles.productList}>
            <div role="row" aria-rowindex={1} className={styles.productListHead}>
              <span role="columnheader">Product</span>
              <span role="columnheader">Category</span>
              <span role="columnheader" className={styles.plRight}>Price</span>
              <span role="columnheader" className={styles.plRight}>Stock</span>
              <span role="columnheader" className={styles.plCenter}>Active</span>
              <span role="columnheader" className={styles.plCenter}>Featured</span>
              <span role="columnheader" className={styles.srOnly}>Actions</span>
            </div>
            {products.map((p, i) => (
              <div role="row" aria-rowindex={i + 2} key={p.id} className={styles.productRow}>
                <div role="cell" className={styles.plProduct}>
                  <Link href={`/admin/products/${encodeURIComponent(p.slug)}`} className={styles.productCellLink}>
                    <span className={styles.productThumb}>
                      <ProductImage src={p.image} alt={p.name} sizes="44px" />
                    </span>
                    <span className={styles.plNameBlock}>
                      <span className={styles.productName}>{p.name}</span>
                      {/* narrow lists fold category, price and stock under the name */}
                      <span className={styles.plMeta}>
                        {p.categoryName ?? "Uncategorized"} · {formatPrice(p.price)} · <span className={cn(p.stock === 0 && styles.cellStockOut)}>{p.stock === 0 ? "Sold out" : `${p.stock} in stock`}</span>
                      </span>
                    </span>
                  </Link>
                </div>
                <div role="cell" className={styles.plCategory}>{p.categoryName ?? "—"}</div>
                <div role="cell" className={styles.plPrice}>{formatPrice(p.price)}</div>
                <div role="cell" className={cn(styles.plStock, p.stock === 0 && styles.cellStockOut)}>{p.stock === 0 ? "Sold out" : p.stock}</div>
                <div role="cell" className={styles.plToggle}>
                  <ProductFlagSwitch productId={p.id} flag="isActive" value={p.isActive} label={`Show ${p.name} in store`} />
                </div>
                <div role="cell" className={styles.plFeatured}>
                  <ProductFlagSwitch productId={p.id} flag="isFeatured" value={p.isFeatured} label={`Feature ${p.name} on home page`} />
                </div>
                <div role="cell" className={styles.plActions}>
                  <ProductRowActions productId={p.id} productSlug={p.slug} name={p.name} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {products.length > 0 && (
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
                {loading ? "Loading more products…" : `Showing ${products.length} of ${totalCount}. Scroll for more.`}
              </span>
              <Button type="button" variant="outline" size="sm" className={styles.pillBtn} disabled={loading} onClick={() => void loadNext()}>
                <ChevronDownIcon className={styles.iconSm} aria-hidden /> Load more
              </Button>
            </>
          ) : (
            <span className={styles.listFooterText}>{totalCount > 1 ? `Showing all ${totalCount} products.` : null}</span>
          )}
        </div>
      )}
    </div>
  )
}
