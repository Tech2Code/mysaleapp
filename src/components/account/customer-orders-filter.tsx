"use client"

import { CheckIcon, RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useOptimistic, useState, type ReactNode } from "react"
import { SearchField } from "@/components/form"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import { Skeletonize } from "@/components/shared/skeletonize"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  customerMonthOptions,
  customerQuickPeriods,
  customerYearOptions,
  DEFAULT_CUSTOMER_PERIOD,
  resolveCustomerPeriod,
} from "@/features/orders/customer-period"
import { PLACEHOLDER_TODAY } from "@/features/orders/placeholders"
import { useFilterNavigation } from "@/hooks/use-filter-navigation"
import { LIMITS } from "@/lib/validation"
import { cn } from "@/lib/utils"
import styles from "./customer-orders-filter.module.css"

export type CustomerOrderRenderItem = {
  id: string
  category: "active" | "delivered" | "cancelled"
  /** In-progress order placed outside the selected period (always listed, shown in its own group). */
  outsidePeriod?: boolean
  hasRefund?: boolean
  refundPending?: boolean
  searchText?: string
  node: ReactNode
}

export type CustomerOrderFilters = {
  /** "30d" | "3m" | "6m" | "all" | "YYYY" | "YYYY-MM" (default "3m"). */
  period?: string
  status?: string
  today?: string
  items?: CustomerOrderRenderItem[]
  emptyPeriodNode?: ReactNode
  emptyTabNode?: ReactNode
  skeletonNode?: ReactNode
}

const MIN_SEARCH_CHARS = 2
const SEARCH_DEBOUNCE_MS = 300
const STATUS_VALUES = ["all", "active", "delivered", "cancelled", "refund"] as const
type StatusValue = (typeof STATUS_VALUES)[number]
const asStatus = (v: string | undefined): StatusValue => (STATUS_VALUES as readonly string[]).includes(v ?? "") ? (v as StatusValue) : "all"

/**
 * Time-period picker inside the filter popup: quick ranges first, then "pick a month": a year row
 * (generated from today, so it rolls forward every January) and that year's 12 months (future months disabled).
 * The popup content unmounts when closed, so the year row re-opens on the year of the current selection.
 */
function PeriodPicker({ today, value, onChange }: { today: string; value: string; onChange: (next: string) => void }) {
  const currentYear = today.slice(0, 4)
  const [pickerYear, setPickerYear] = useState(/^\d{4}/.test(value) ? value.slice(0, 4) : currentYear)
  const years = customerYearOptions(today, pickerYear)
  const months = customerMonthOptions(today, pickerYear)
  const selectedLabel = resolveCustomerPeriod({ period: value }, today).label

  return (
    <div className={styles.dialogSections}>
      <section aria-labelledby="orders-filter-quick">
        <h3 id="orders-filter-quick" className={styles.sectionTitle}>Quick range</h3>
        <div role="radiogroup" aria-labelledby="orders-filter-quick" className={styles.chipGrid}>
          {customerQuickPeriods().map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={value === o.value}
              onClick={() => onChange(o.value)}
              className={cn(styles.chip, value === o.value && styles.chipSelected)}
            >
              {value === o.value && <CheckIcon className={styles.chipCheck} aria-hidden="true" />}
              {o.label}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="orders-filter-month">
        <h3 id="orders-filter-month" className={styles.sectionTitle}>Or pick a month</h3>
        <div role="group" aria-label="Year" className={styles.yearRow}>
          {years.map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={pickerYear === y}
              onClick={() => setPickerYear(y)}
              className={cn(styles.yearBtn, pickerYear === y && styles.yearBtnSelected)}
            >
              {y}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label={`Months of ${pickerYear}`} className={styles.monthGrid}>
          <button
            type="button"
            role="radio"
            aria-checked={value === pickerYear}
            onClick={() => onChange(pickerYear)}
            className={cn(styles.monthBtn, styles.wholeYearBtn, value === pickerYear && styles.monthBtnSelected)}
          >
            Whole {pickerYear}
          </button>
          {months.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={value === m.value}
              disabled={m.disabled}
              onClick={() => onChange(m.value)}
              className={cn(styles.monthBtn, value === m.value && styles.monthBtnSelected)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <p className={styles.selectionNote} aria-live="polite">
        Showing orders from <strong>{selectedLabel}</strong>. Orders still in progress are always shown.
      </p>
    </div>
  )
}

/**
 * Search box + one filter icon. The icon opens a popup with "Show orders from" (time period, server-side,
 * default last 3 months), applied on "Show results". The status tabs (All / Active / …) stay inline and
 * switch instantly on the client.
 */
export function CustomerOrdersFilterBar(current: CustomerOrderFilters) {
  const today = current.today ?? PLACEHOLDER_TODAY
  const serverPeriod = resolveCustomerPeriod({ period: current.period }, today).value
  const { loading, navigate, expect } = useFilterNavigation(serverPeriod)
  const [period, setOptimisticPeriod] = useOptimistic(serverPeriod, (_prev, next: string) => next)
  const [status, setStatus] = useState<StatusValue>(asStatus(current.status))
  const [prevServerStatus, setPrevServerStatus] = useState(current.status)
  if (current.status !== prevServerStatus) {
    setPrevServerStatus(current.status)
    setStatus(asStatus(current.status))
  }

  const [open, setOpen] = useState(false)
  const [draftPeriod, setDraftPeriod] = useState(period)

  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  useEffect(() => {
    const typed = query.trim()
    if (typed.length < MIN_SEARCH_CHARS) return
    const timer = window.setTimeout(() => setDebouncedQuery(typed), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query])
  const handleQueryChange = (val: string) => {
    setQuery(val)
    if (val.trim().length < MIN_SEARCH_CHARS) setDebouncedQuery("")
  }
  const clearSearch = () => {
    setQuery("")
    setDebouncedQuery("")
  }

  const periodLabel = resolveCustomerPeriod({ period }, today).label
  const isDefaultPeriod = period === DEFAULT_CUSTOMER_PERIOD
  const hasActiveFilters = status !== "all" || !isDefaultPeriod || Boolean(query.trim())

  const rawItems = current.items
  const trimmedQuery = query.trim().length < MIN_SEARCH_CHARS ? "" : debouncedQuery.trim().toLowerCase()
  const queryTokens = trimmedQuery ? trimmedQuery.split(/\s+/) : []
  const items = rawItems
    ? queryTokens.length > 0
      ? rawItems.filter((i) => {
          const haystack = (i.searchText ?? "").toLowerCase()
          return queryTokens.every((tok) => haystack.includes(tok))
        })
      : rawItems
    : undefined

  const count = (pick: (i: CustomerOrderRenderItem) => boolean) => items?.filter(pick).length
  const activeCount = count((i) => i.category === "active")
  const refundPendingCount = items ? items.filter((i) => i.refundPending).length : 0
  const statusTabs: { value: StatusValue; label: string; count?: number; attention: boolean }[] = [
    { value: "all", label: "All", count: items?.length, attention: false },
    { value: "active", label: "Active", count: activeCount, attention: (activeCount ?? 0) > 0 },
    { value: "delivered", label: "Delivered", count: count((i) => i.category === "delivered"), attention: false },
    { value: "cancelled", label: "Cancelled", count: count((i) => i.category === "cancelled"), attention: false },
    { value: "refund", label: "Refund", count: count((i) => Boolean(i.hasRefund)), attention: refundPendingCount > 0 },
  ]

  const buildUrl = (nextPeriod: string) => {
    const sp = new URLSearchParams()
    if (nextPeriod !== DEFAULT_CUSTOMER_PERIOD) sp.set("period", nextPeriod)
    return `/account/orders${sp.size ? `?${sp}` : ""}`
  }

  /** Period is fetched from the server; status switches instantly on the client. */
  const applyPeriod = (nextPeriod: string) => {
    if (nextPeriod === period) return
    navigate(buildUrl(nextPeriod), () => setOptimisticPeriod(nextPeriod))
  }

  const handleOpenChange = (next: boolean) => {
    if (next) setDraftPeriod(period)
    setOpen(next)
  }

  const visibleItems = items
    ? items.filter((i) => {
        if (status === "all") return true
        if (status === "refund") return Boolean(i.hasRefund)
        return i.category === status
      })
    : []

  const inPeriodItems = visibleItems.filter((i) => !i.outsidePeriod)
  const outsideItems = visibleItems.filter((i) => i.outsidePeriod)
  const draftIsDefault =draftPeriod === DEFAULT_CUSTOMER_PERIOD

  return (
    <div>
      <div className={styles.filterCard}>
        <div className={styles.topRow}>
          <div className={styles.searchWrap}>
            <SearchField
              label="Search my orders"
              maxLength={LIMITS.orderSearch.max}
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onClear={clearSearch}
              placeholder="Search product, order ID, city, tracking or UTR…"
            />
          </div>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={isDefaultPeriod ? "Filters" : "Filters, time period changed"}
            onClick={() => handleOpenChange(true)}
            className={cn(styles.filterBtn, !isDefaultPeriod && styles.filterBtnActive)}
          >
            <SlidersHorizontalIcon className={styles.filterIcon} aria-hidden="true" />
            <span className={styles.filterBtnText}>Filters</span>
            {!isDefaultPeriod && <span className={styles.filterBadge} aria-hidden="true">1</span>}
          </button>
        </div>

        <SegmentedTabs
          variant="underline"
          ariaLabel="Order status"
          value={status}
          onChange={(v) => setStatus(asStatus(v))}
          items={statusTabs.map((tab) => ({ value: tab.value, label: tab.label, count: tab.count, attention: tab.attention }))}
        />

        <div className={styles.summaryRow}>
          <p className={styles.summaryText}>
            <span key={periodLabel} className={styles.summaryChip}>{periodLabel}</span>
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className={styles.resetLink}
              onClick={() => {
                clearSearch()
                setStatus("all")
                applyPeriod(DEFAULT_CUSTOMER_PERIOD)
              }}
            >
              <RotateCcwIcon className={styles.resetIcon} aria-hidden="true" /> Reset
            </button>
          )}
        </div>
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent mobileFullScreen drawer>
          <DialogHeader>
            <DialogTitle>Filter orders</DialogTitle>
            <DialogDescription>Choose which period&rsquo;s orders to show.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <PeriodPicker today={today} value={draftPeriod} onChange={setDraftPeriod} />
          </DialogBody>
          <DialogFooter>
            <div className={styles.footerActions}>
              <Button
                type="button"
                variant="outline"
                disabled={draftIsDefault}
                className={styles.pillBtn}
                onClick={() => setDraftPeriod(DEFAULT_CUSTOMER_PERIOD)}
              >
                <RotateCcwIcon className={styles.btnIcon} aria-hidden="true" /> Clear
              </Button>
              {/* A real <Link>: the dialog's history handling knows link navigations and won't call history.back() over them. */}
              {draftPeriod === period ? (
                <Button type="button" className={styles.pillBtn} onClick={() => setOpen(false)}>
                  <CheckIcon className={styles.btnIcon} aria-hidden="true" /> Show results
                </Button>
              ) : (
                <Link
                  href={buildUrl(draftPeriod)}
                  className={cn(buttonVariants(), styles.pillBtn)}
                  onClick={() => {
                    expect(draftPeriod)
                    setOpen(false)
                  }}
                >
                  <CheckIcon className={styles.btnIcon} aria-hidden="true" /> Show results
                </Link>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {rawItems && (
        <div aria-busy={loading}>
          {loading ? (
            <Skeletonize>{current.skeletonNode}</Skeletonize>
          ) : rawItems.length === 0 && !trimmedQuery ? (
            current.emptyPeriodNode
          ) : visibleItems.length === 0 ? (
            trimmedQuery && period !== "all" ? (
              <div className={styles.noMatchBox}>
                <p className={styles.noMatchTitle}>No orders matching &ldquo;{debouncedQuery.trim()}&rdquo; in {periodLabel.toLowerCase()}</p>
                <p className={styles.noMatchSub}>Search across all your past orders to find older purchases.</p>
                <div className={styles.noMatchActions}>
                  <Button type="button" variant="primary" onClick={() => {
                    setStatus("all")
                    applyPeriod("all")
                  }}>
                    Search in all-time orders
                  </Button>
                  <Button type="button" variant="outline" onClick={clearSearch}>
                    Clear search
                  </Button>
                </div>
              </div>
            ) : (
              current.emptyTabNode
            )
          ) : (
            <>
              {inPeriodItems.length > 0 && (
                <ul className={styles.ordersList}>
                  {inPeriodItems.map((item) => (
                    <li key={item.id}>{item.node}</li>
                  ))}
                </ul>
              )}
              {outsideItems.length > 0 && (
                <section className={styles.outsideGroup} aria-labelledby="orders-outside-period">
                  <h3 id="orders-outside-period" className={styles.outsideTitle}>
                    {inPeriodItems.length === 0 ? `No orders in ${periodLabel}. ` : ""}Still in progress, placed on other dates
                  </h3>
                  <ul className={styles.ordersList}>
                    {outsideItems.map((item) => (
                      <li key={item.id}>{item.node}</li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
