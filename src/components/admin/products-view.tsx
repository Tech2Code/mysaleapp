"use client"

import { BellRingIcon, CheckIcon, LayoutGridIcon, ListIcon, PlusIcon, Trash2Icon, UploadIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import { AdminPageHeader } from "@/components/admin/admin-page-header"
import { ProductImportDialog } from "@/components/admin/product-import-dialog"
import { ProductsInfiniteList } from "@/components/admin/products-infinite-list"
import { SearchField, SelectField } from "@/components/form"
import { WhatsAppIcon } from "@/components/store/brand-icons"
import { ProductImage } from "@/components/store/product-image"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import { Skeletonize } from "@/components/shared/skeletonize"
import { Button, buttonVariants } from "@/components/ui/button"
import { siteConfig } from "@/config/site"
import { whatsappLink } from "@/features/orders/whatsapp"
import { deleteStockAlert, markStockAlertNotified } from "@/features/products/actions"
import {
  productFiltersSignature,
  productFiltersToSearchParams,
  sanitizeProductSearch,
  type AdminProductCounts,
  type AdminProductFilters,
  type ProductStockFilter,
} from "@/features/products/admin-filters"
import { placeholderAdminProducts } from "@/features/products/placeholders"
import type { AdminProductRow, StockAlert } from "@/features/products/types"
import { useFilterNavigation } from "@/hooks/use-filter-navigation"
import { revealTop } from "@/hooks/use-reveal-on-change"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./admin-views.module.css"

const CHIP_LABELS: { id: ProductStockFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "hidden", label: "Hidden" },
  { id: "featured", label: "Featured" },
  { id: "low-stock", label: "Low stock (≤5)" },
  { id: "sold-out", label: "Sold out" },
]
const ALL_CATEGORIES = "__all__"

const EMPTY_STOCK_ALERTS: StockAlert[] = []

/**
 * The admin products page. The page passes real data (page 1 of the filtered list); loading.tsx passes placeholders
 * inside <Skeletonize>. Search, chips and category are server-side filters (URL), more rows load as you scroll.
 */
export function ProductsView({
  products,
  total,
  counts,
  categories,
  filters,
  stockAlerts = EMPTY_STOCK_ALERTS,
  shopName = "our store",
}: {
  products: AdminProductRow[]
  total: number
  counts: AdminProductCounts
  categories: { id: string; name: string }[]
  filters: AdminProductFilters
  stockAlerts?: StockAlert[]
  shopName?: string
}) {
  const router = useRouter()
  const [viewMode, setViewMode] = useState<"tiles" | "table">("table")
  const { loading, navigate } = useFilterNavigation(productFiltersSignature(filters))
  const [applied, setApplied] = useOptimistic<AdminProductFilters, Partial<AdminProductFilters>>(filters, (state, next) => ({ ...state, ...next }))
  const [query, setQuery] = useState(filters.q)
  // Searches this box sent that the server has not answered yet: an answer for one of them must never overwrite
  // what the admin typed since (same guard as the admin orders search).
  const sentQueries = useRef<string[]>([])
  const [importOpen, setImportOpen] = useState(false)
  const [alerts, setAlerts] = useState<StockAlert[]>(stockAlerts)
  const [prevStockAlerts, setPrevStockAlerts] = useState<StockAlert[]>(stockAlerts)
  if (stockAlerts !== prevStockAlerts) {
    setPrevStockAlerts(stockAlerts)
    setAlerts(stockAlerts)
  }
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null)
  const [, startAlertTransition] = useTransition()

  const waitingAlerts = useMemo(() => alerts.filter((a) => a.status === "waiting"), [alerts])
  const readyToNotify = useMemo(() => waitingAlerts.filter((a) => a.productStock > 0), [waitingAlerts])
  const [alertsLimit, setAlertsLimit] = useState(10)
  const orderedAlerts = useMemo(
    () => [...readyToNotify, ...waitingAlerts.filter((a) => a.productStock <= 0)],
    [readyToNotify, waitingAlerts]
  )
  const waitingByProduct = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of waitingAlerts) map.set(a.productId, (map.get(a.productId) ?? 0) + 1)
    return map
  }, [waitingAlerts])

  const handleMarkNotified = (alertId: string) => {
    setBusyAlertId(alertId)
    startAlertTransition(async () => {
      const res = await markStockAlertNotified(alertId)
      setBusyAlertId(null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, status: "notified" } : a)))
      toast.success("Marked as notified")
      router.refresh()
    })
  }

  const handleDeleteAlert = (alertId: string) => {
    setBusyAlertId(alertId)
    startAlertTransition(async () => {
      const res = await deleteStockAlert(alertId)
      setBusyAlertId(null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setAlerts((prev) => prev.filter((a) => a.id !== alertId))
      toast.success("Alert removed")
      router.refresh()
    })
  }

  const buildRestockWaHref = (a: StockAlert) => {
    const greeting = a.customerName.trim() ? `Hi ${a.customerName.trim()}!` : "Hi!"
    const itemTitle = a.variantLabel ? `${a.productName} (${a.variantLabel})` : a.productName
    const productUrl = a.productSlug ? ` ${siteConfig.url}/products/${a.productSlug}` : ""
    const msg = `${greeting} Good news from ${shopName} — "${itemTitle}" is back in stock! Order yours before it sells out:${productUrl}`
    return whatsappLink(`91${a.phone}`, msg)
  }

  useEffect(() => {
    try {
      localStorage.removeItem("admin_products_view")
    } catch {}

    const mql = window.matchMedia("(max-width: 767px)")
    const syncView = () => {
      const isMobile = mql.matches
      const key = isMobile ? "admin_products_view_mobile" : "admin_products_view_desktop"
      try {
        const saved = localStorage.getItem(key)
        if (saved === "table" || saved === "tiles") {
          setViewMode(saved)
          return
        }
      } catch {}
      // Default: mobile = tiles, web = list (table)
      setViewMode(isMobile ? "tiles" : "table")
    }

    syncView()
    mql.addEventListener("change", syncView)
    return () => mql.removeEventListener("change", syncView)
  }, [])

  const changeView = (mode: "tiles" | "table") => {
    setViewMode(mode)
    try {
      const isMobile = window.matchMedia("(max-width: 767px)").matches
      const key = isMobile ? "admin_products_view_mobile" : "admin_products_view_desktop"
      localStorage.setItem(key, mode)
    } catch {}
  }

  useEffect(() => {
    const sent = sentQueries.current.indexOf(filters.q)
    if (sent !== -1) {
      sentQueries.current.splice(0, sent + 1)
      return
    }
    // the URL changed from outside (browser Back, a link): follow it
    setQuery(filters.q)
  }, [filters.q])

  const go = (next: Partial<AdminProductFilters>, options?: { quiet?: boolean }) => {
    const merged = { ...applied, ...next }
    if (next.q !== undefined) sentQueries.current.push(next.q)
    const sp = productFiltersToSearchParams(merged)
    // a new filter shortens the list: bring its top into view, or the reader stays at the bottom and every page loads in a row
    revealTop()
    navigate(`/admin/products${sp.size ? `?${sp}` : ""}`, () => setApplied(next), { quiet: options?.quiet })
  }
  const goRef = useRef(go)
  useEffect(() => {
    goRef.current = go
  })

  // Search as you type: wait for a short pause (and at least 2 characters, or empty to clear), then update the list.
  useEffect(() => {
    // same cleaning as the server, so what we compare is what the URL will carry
    const typed = sanitizeProductSearch(query)
    if (typed.length === 1) return
    if (typed === applied.q) return
    const timer = setTimeout(() => goRef.current({ q: typed }, { quiet: true }), 350)
    return () => clearTimeout(timer)
  }, [query, applied.q])

  const categoryName = categories.find((c) => c.id === applied.category)?.name
  const hasFilters = applied.filter !== "all" || Boolean(applied.category) || Boolean(applied.q)
  const neverHadProducts = counts.all === 0 && !applied.category && !applied.q && applied.filter === "all"
  const categoryOptions = useMemo(
    () => [{ value: ALL_CATEGORIES, label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))],
    [categories]
  )

  return (
    <>
      <AdminPageHeader
        eyebrow="Catalogue"
        title="Products"
        description={
          categoryName
            ? `${counts.all} in ${categoryName} · ${counts.active} visible in store`
            : `${counts.all} product${counts.all === 1 ? "" : "s"} · ${counts.active} visible in store`
        }
        actions={
          <div className={styles.headerActions}>
            <SegmentedTabs
              layout="inline"
              size="sm"
              ariaLabel="View format"
              value={viewMode}
              onChange={changeView}
              items={[
                { value: "table", label: "List", icon: ListIcon, ariaLabel: "List view" },
                { value: "tiles", label: "Tiles", icon: LayoutGridIcon, ariaLabel: "Tile view" },
              ]}
            />
            <Button type="button" variant="outline" size="sm" className={styles.addProductBtn} onClick={() => setImportOpen(true)}>
              <UploadIcon className={styles.iconSm} /> Import CSV
            </Button>
          </div>
        }
        primaryAction={
          <div className={styles.primaryActionWrap}>
            <Link href="/admin/products/new" prefetch={true} aria-label="Add product" className={cn(buttonVariants({ size: "sm" }), styles.addProductBtn)}>
              <PlusIcon className={styles.iconSm} /> Add
            </Link>
          </div>
        }
      />

      <ProductImportDialog open={importOpen} onOpenChange={setImportOpen} />

      {waitingAlerts.length > 0 && (
        <section aria-label="Back in stock customer alerts" className={cn("adminCard", styles.restockAlertsCard)}>
          <div className={styles.restockAlertsHeader}>
            <div className={styles.restockAlertsTitleRow}>
              <BellRingIcon className={styles.restockBellIcon} aria-hidden />
              <h2 className={styles.restockAlertsHeading}>Back-in-stock alerts</h2>
              {readyToNotify.length > 0 && (
                <span className={styles.readyNotifyBadge}>
                  {readyToNotify.length} ready to notify
                </span>
              )}
              <span className={styles.waitingCountPill}>{waitingAlerts.length} waiting</span>
            </div>
            <p className={styles.restockAlertsDesc}>
              Customers who asked for a WhatsApp alert when sold-out items return. Restocked items appear first.
            </p>
          </div>
          <ul className={styles.restockAlertsList}>
            {orderedAlerts.slice(0, alertsLimit).map((a) => {
              const isReady = a.productStock > 0
              const isBusy = busyAlertId === a.id
              return (
                <li key={a.id} className={cn(styles.restockAlertRow, isReady && styles.restockAlertRowReady)}>
                  <div className={styles.restockAlertLeft}>
                    <Link href={`/admin/products/${encodeURIComponent(a.productSlug)}`} className={styles.restockAlertThumb}>
                      <ProductImage src={a.productImage} alt={a.productName} sizes="44px" />
                    </Link>
                    <div className={styles.restockAlertInfo}>
                      <div className={styles.restockAlertProductLine}>
                        <Link href={`/admin/products/${encodeURIComponent(a.productSlug)}`} className={styles.restockAlertProductName}>
                          {a.productName}
                        </Link>
                        {a.variantLabel && (
                          <span className={styles.waitingCountPill}>{a.variantLabel}</span>
                        )}
                        <span className={cn(styles.restockStockPill, isReady ? styles.restockStockIn : styles.restockStockOut)}>
                          {isReady ? `${a.productStock} in stock` : "Sold out"}
                        </span>
                      </div>
                      <p className={styles.restockCustomerLine}>
                        <span className={styles.restockCustomerName}>{a.customerName || "Customer"}</span> · +91 {a.phone} · Requested {formatDate(a.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className={styles.restockAlertActions}>
                    {isReady && (
                      <a
                        href={buildRestockWaHref(a)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "whatsapp", size: "sm" })}
                      >
                        <WhatsAppIcon className={styles.iconSm} /> Notify on WhatsApp
                      </a>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => handleMarkNotified(a.id)}
                      className={styles.restockMarkBtn}
                    >
                      <CheckIcon className={styles.iconSm} /> Done
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={isBusy}
                      aria-label={`Dismiss alert for ${a.customerName || a.phone}`}
                      onClick={() => handleDeleteAlert(a.id)}
                      className={styles.restockDeleteBtn}
                    >
                      <Trash2Icon className={styles.iconSm} />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
          {orderedAlerts.length > alertsLimit && (
            <div className={styles.listLoadMoreRow}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAlertsLimit((n) => n + 10)}
                className={styles.listLoadMoreBtn}
              >
                Show more alerts ({orderedAlerts.length - alertsLimit} remaining)
              </Button>
            </div>
          )}
        </section>
      )}

      {(!neverHadProducts || loading) && (
        <div data-reveal-top className={cn("adminCard", styles.filterBar)}>
          <SegmentedTabs
            variant="pills"
            role="group"
            size="sm"
            ariaLabel="Filter products"
            value={applied.filter}
            onChange={(chip) => go({ filter: chip })}
            items={CHIP_LABELS.map((chip) => ({ value: chip.id, label: chip.label, count: counts[chip.id] }))}
          />
          <div className={styles.filterInputs}>
            <div className={styles.searchWrap}>
              <SearchField
                label="Search products"
                fieldSize="md"
                placeholder="Search by name or slug…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClear={query ? () => setQuery("") : undefined}
              />
            </div>
            {categories.length > 0 && (
              <div className={styles.categoryWrap}>
                <SelectField
                  label="Category"
                  hideLabel
                  fieldSize="md"
                  noErrorSpace
                  prefix="Category:"
                  options={categoryOptions}
                  value={applied.category ?? ALL_CATEGORIES}
                  activeFilter={Boolean(applied.category)}
                  onValueChange={(v) => go({ category: v === ALL_CATEGORIES ? null : v })}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {neverHadProducts ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>No products yet</p>
          <p className={styles.emptySubtitle}>Add your first product to start selling.</p>
        </div>
      ) : loading ? (
        <div aria-busy="true">
          <Skeletonize>
            <ProductsInfiniteList initialProducts={placeholderAdminProducts(12)} total={12} filters={applied} viewMode={viewMode} waitingByProduct={waitingByProduct} />
          </Skeletonize>
        </div>
      ) : total === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>No products match your search or filter</p>
          <p className={styles.emptySubtitle}>Try clearing the search query or switching to All products.</p>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("")
                go({ filter: "all", category: null, q: "" })
              }}
              className={styles.showAllBtn}
            >
              Show all products
            </Button>
          )}
        </div>
      ) : (
        <ProductsInfiniteList
          key={productFiltersSignature(filters)}
          initialProducts={products}
          total={total}
          filters={filters}
          viewMode={viewMode}
          waitingByProduct={waitingByProduct}
        />
      )}
    </>
  )
}
