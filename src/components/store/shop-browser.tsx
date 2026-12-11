"use client"

import { useEffect, useOptimistic, useRef, useState } from "react"
import { SearchField, SelectField } from "@/components/form"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import { Skeletonize } from "@/components/shared/skeletonize"
import { useFilterNavigation } from "@/hooks/use-filter-navigation"
import { placeholderCards } from "@/features/products/placeholders"
import { PRODUCTS_PER_PAGE, SHOP_SORTS, shopFiltersSignature, shopFiltersToSearchParams, type ShopFilters, type ShopPageResult, type ShopSort } from "@/features/products/shop-query"
import type { Category } from "@/features/products/types"
import { LIMITS } from "@/lib/validation"
import styles from "./product-browser.module.css"
import { ProductCard } from "./product-card"
import { ShopResults } from "./shop-results"

const SORT_OPTIONS = Object.entries(SHOP_SORTS).map(([value, label]) => ({ value, label }))

/**
 * The shop list. The URL (`?q=&category=&sort=&page=`) is the state: the server searches, sorts and pages, this only
 * navigates (`useFilterNavigation`: skeleton while the new page loads) and shows what the server sent. `categories`
 * null = no filter bar (a category page: the category is fixed by the path).
 */
export function ShopBrowser({
  basePath,
  categories,
  filters,
  result,
  preview = false,
}: {
  basePath: string
  categories: Pick<Category, "name" | "slug">[] | null
  filters: ShopFilters
  result: ShopPageResult
  preview?: boolean
}) {
  const { loading, navigate } = useFilterNavigation(shopFiltersSignature(filters))
  const [applied, setApplied] = useOptimistic<ShopFilters, Partial<ShopFilters>>(filters, (state, next) => ({ ...state, ...next }))
  const [query, setQuery] = useState(filters.q)
  // Searches this box sent that the server has not answered yet: an answer for one of them must never overwrite what was typed since.
  const sentQueries = useRef<string[]>([])
  const barRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  // Bumped to start the current run again at its first page without a server round trip (see `go`).

  useEffect(() => {
    const sent = sentQueries.current.indexOf(filters.q)
    if (sent !== -1) {
      sentQueries.current.splice(0, sent + 1)
      return
    }
    // the URL changed from outside (browser Back, a link): follow it
    setQuery(filters.q)
  }, [filters.q])

  // Brings the top of the results back under the sticky bar. Instant, never smooth: a smooth scroll still running when the
  // shorter list arrives is clamped by the browser and leaves the reader at the bottom of the page.
  const scrollToResults = () => {
    const el = anchorRef.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start", behavior: "instant" })
  }

  const go = (next: Partial<ShopFilters>, options?: { quiet?: boolean }) => {
    // a new filter starts again at page 1; a page button only changes the page
    const merged = { ...applied, page: 1, ...next }
    // only a search the server will actually answer is tracked (an unchanged `q` never produces a new answer to consume it)
    if (next.q !== undefined && next.q !== applied.q) sentQueries.current.push(next.q)
    // a category page carries its category in the path, never in the query
    const qs = shopFiltersToSearchParams(categories ? merged : { ...merged, category: "all" }).toString()
    scrollToResults() // the new list is shorter: bring its top into view or the reader stays at the bottom
    navigate(`${basePath}${qs ? `?${qs}` : ""}`, () => setApplied(merged), { quiet: options?.quiet })
  }
  const goRef = useRef(go)
  useEffect(() => {
    goRef.current = go
  })

  // Search as you type: a short pause, then at least 2 characters (or empty to clear).
  useEffect(() => {
    if (!categories) return
    const typed = query.trim().slice(0, LIMITS.search.max)
    if (typed.length === 1 || typed === applied.q) return
    const timer = setTimeout(() => goRef.current({ q: typed }, { quiet: true }), 350)
    return () => clearTimeout(timer)
  }, [query, applied.q, categories])

  // The filter bar gets its frosted look only once it is stuck under the header.
  useEffect(() => {
    if (preview) return
    const bar = barRef.current
    if (!bar) return
    let rafId = 0
    const checkStuck = () => {
      rafId = 0
      const parsedTop = parseFloat(getComputedStyle(bar).top)
      const stickyTop = Number.isFinite(parsedTop) ? parsedTop : 64
      bar.toggleAttribute("data-stuck", window.scrollY > 8 && bar.getBoundingClientRect().top <= stickyTop + 1)
    }
    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(checkStuck)
    }
    checkStuck()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
    }
  }, [preview])

  const clearAll = () => {
    setQuery("")
    go({ q: "", category: "all" })
  }
  const sortSelect = (className: string, fieldSize?: "md") => (
    <SelectField label="Sort products" hideLabel pill fieldSize={fieldSize} prefix="Sort:" containerClassName={className} value={applied.sort} onValueChange={(next) => go({ sort: next as ShopSort })} options={SORT_OPTIONS} />
  )
  const chips = categories ? [{ slug: "all", name: "All" }, ...categories] : []
  const noun = result.total === 1 ? "product" : "products"

  return (
    <div>
      {categories && (
        <div ref={barRef} className={styles.stickyFilterBar}>
          <div className={styles.controlsRow}>
            <SearchField
              label="Search products"
              pill
              maxLength={LIMITS.search.max}
              containerClassName={styles.searchGrow}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search candles, vases, gifts…"
            />
            {sortSelect(styles.sortSelectWidth)}
          </div>
          <SegmentedTabs variant="pills" role="group" ariaLabel="Filter by category" value={applied.category} onChange={(next) => go({ category: next })} items={chips.map((c) => ({ value: c.slug, label: c.name }))} />
        </div>
      )}

      <div ref={anchorRef} className={categories ? styles.resultsAnchor : styles.resultsAnchorBare} aria-busy={loading}>
        {categories && (
          <div className={styles.resultsHeaderRow}>
            <p className={styles.resultsCountText} aria-live="polite">
              {loading ? "Loading…" : `${result.total} ${noun}${result.totalPages > 1 ? ` · Page ${result.page} of ${result.totalPages}` : ""}`}
            </p>
            {sortSelect(styles.mobileSortSelect, "md")}
          </div>
        )}

        {loading ? (
          <Skeletonize>
            <div className={styles.browserGrid}>
              {placeholderCards(PRODUCTS_PER_PAGE).map((c) => (
                <div key={c.id}>
                  <ProductCard product={c} />
                </div>
              ))}
            </div>
          </Skeletonize>
        ) : (
          <div className={result.fallback ? styles.noMatchStack : undefined}>
            {result.fallback && (
              <div className={styles.noMatchBanner}>
                <p className={styles.noMatchTitle}>No exact matches for “{applied.q || chips.find((c) => c.slug === applied.category)?.name || applied.category}” — showing popular picks you might like</p>
                {categories && (
                  <button type="button" onClick={clearAll} className={styles.clearFiltersBtn}>
                    Clear filters &amp; show all products
                  </button>
                )}
              </div>
            )}
            <ShopResults key={shopFiltersSignature(filters)} result={result} onPageChange={(page) => go({ page })} />
          </div>
        )}
      </div>
    </div>
  )
}
