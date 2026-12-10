"use client"

import { useSearchParams } from "next/navigation"
import { useCallback, useRef, useState } from "react"
import { Pagination } from "@/components/shared/pagination"
import { useLoadMoreSentinel } from "@/hooks/use-load-more-sentinel"
import type { ProductCardData } from "@/features/products/types"
import { ProductGrid } from "./product-grid"
import { PRODUCTS_PER_PAGE } from "./product-browser"
import styles from "./paged-product-grid.module.css"

/** A product grid with page buttons AND scroll-loading (same behaviour as /products). The page lives in `?page=`. */
export function PagedProductGrid({ products }: { products: ProductCardData[] }) {
  const raw = Number.parseInt(useSearchParams().get("page") ?? "1", 10)
  const totalPages = Math.max(1, Math.ceil(products.length / PRODUCTS_PER_PAGE))
  const initial = Number.isFinite(raw) ? Math.min(Math.max(1, raw), totalPages) : 1
  // The shown run is pages startPage..page: a button starts a new run, scrolling appends to it.
  const [{ page, startPage }, setRun] = useState({ page: initial, startPage: initial })
  const topRef = useRef<HTMLDivElement>(null)

  const writeUrl = (next: number) => {
    const sp = new URLSearchParams(window.location.search)
    if (next > 1) sp.set("page", String(next))
    else sp.delete("page")
    const qs = sp.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`)
  }

  const goTo = useCallback((next: number) => {
    setRun({ page: next, startPage: next })
    writeUrl(next)
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [])

  const shown = products.slice((startPage - 1) * PRODUCTS_PER_PAGE, page * PRODUCTS_PER_PAGE)
  const hasMore = page < totalPages
  const sentinelRef = useLoadMoreSentinel(hasMore, shown.length, () => {
    setRun({ page: page + 1, startPage })
    writeUrl(page + 1)
  })

  return (
    <div ref={topRef} className={styles.pagedGrid}>
      <ProductGrid products={shown} />
      {hasMore && <div ref={sentinelRef} aria-hidden="true" />}
      <Pagination page={page} firstPage={startPage} totalPages={totalPages} totalItems={products.length} pageSize={PRODUCTS_PER_PAGE} onPageChange={goTo} />
    </div>
  )
}
