"use client"

import { CheckIcon, RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useOptimistic, useRef, useState, type ReactNode } from "react"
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
import { cleanOrderSearch, myOrdersHref, myOrdersSignature, type MyOrderTab, type MyOrdersFilters } from "@/features/orders/my-orders-filters"
import type { MyOrdersData } from "@/features/orders/queries"
import { useFilterNavigation } from "@/hooks/use-filter-navigation"
import { LIMITS } from "@/lib/validation"
import { cn } from "@/lib/utils"
import styles from "./customer-orders-filter.module.css"
import { MyOrderCard } from "./my-order-card"
import { MyOrdersList } from "./my-orders-list"

type Applied = { period: string; status: MyOrderTab; q: string }

export type CustomerOrdersBarProps = {
  /** The filters the server applied to `data`. */
  filters: MyOrdersFilters
  data: MyOrdersData
  emptyPeriodNode: ReactNode
  emptyTabNode: ReactNode
  skeletonNode: ReactNode
}

const SEARCH_DEBOUNCE_MS = 350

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
 * Search box + one filter icon + the status tabs. The URL (`?period=&status=&q=`) is the state: every change navigates
 * (`useFilterNavigation`: skeleton while the server answers) and the server filters, counts and pages; the list then scroll-loads.
 * The icon opens a popup with "Show orders from" (time period, default last 3 months), applied on "Show results".
 */
export function CustomerOrdersFilterBar({ filters, data, emptyPeriodNode, emptyTabNode, skeletonNode }: CustomerOrdersBarProps) {
  const { today } = filters
  const { loading, navigate, expect } = useFilterNavigation(myOrdersSignature(filters))
  const [applied, setApplied] = useOptimistic<Applied, Partial<Applied>>(
    { period: filters.period, status: filters.status, q: filters.q },
    (state, next) => ({ ...state, ...next })
  )
  const { period, status } = applied
  const [open, setOpen] = useState(false)
  const [draftPeriod, setDraftPeriod] = useState(period)
  const [query, setQuery] = useState(filters.q)
  // Searches this box sent that the server has not answered yet: an answer for one of them must never overwrite what was typed since.
  const sentQueries = useRef<string[]>([])
  useEffect(() => {
    const sent = sentQueries.current.indexOf(filters.q)
    if (sent !== -1) {
      sentQueries.current.splice(0, sent + 1)
      return
    }
    // the URL changed from outside (browser Back, a link): follow it
    setQuery(filters.q)
  }, [filters.q])

  const go = (next: Partial<Applied>, options?: { quiet?: boolean }) => {
    const merged = { ...applied, ...next }
    if (next.q !== undefined && next.q !== applied.q) sentQueries.current.push(next.q)
    navigate(myOrdersHref(merged), () => setApplied(next), options)
  }
  const goRef = useRef(go)
  useEffect(() => {
    goRef.current = go
  })
  useEffect(() => {
    const typed = cleanOrderSearch(query)
    if (typed.length === 1 || typed === applied.q) return
    const timer = setTimeout(() => goRef.current({ q: typed }, { quiet: true }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, applied.q])

  const periodLabel = resolveCustomerPeriod({ period }, today).label
  const isDefaultPeriod = period === DEFAULT_CUSTOMER_PERIOD
  const hasActiveFilters = status !== "all" || !isDefaultPeriod || Boolean(query.trim())
  const { counts } = data
  const statusTabs: { value: MyOrderTab; label: string; attention: boolean }[] = [
    { value: "all", label: "All", attention: false },
    { value: "active", label: "Active", attention: counts.active > 0 },
    { value: "delivered", label: "Delivered", attention: false },
    { value: "cancelled", label: "Cancelled", attention: false },
    { value: "refund", label: "Refund", attention: false },
  ]

  const handleOpenChange = (next: boolean) => {
    if (next) setDraftPeriod(period)
    setOpen(next)
  }
  const nothingToShow = data.orders.length === 0 && data.outside.length === 0
  const draftIsDefault = draftPeriod === DEFAULT_CUSTOMER_PERIOD

  return (
    <div>
      <div className={styles.filterCard}>
        <div className={styles.topRow}>
          <div className={styles.searchWrap}>
            <SearchField
              label="Search my orders"
              maxLength={LIMITS.orderSearch.max}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery("")}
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
          onChange={(v) => go({ status: v as MyOrderTab })}
          items={statusTabs.map((tab) => ({ value: tab.value, label: tab.label, count: counts[tab.value], attention: tab.attention }))}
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
                setQuery("")
                go({ period: DEFAULT_CUSTOMER_PERIOD, status: "all", q: "" })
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
                  href={myOrdersHref({ ...applied, period: draftPeriod })}
                  className={cn(buttonVariants(), styles.pillBtn)}
                  onClick={() => {
                    expect(myOrdersSignature({ ...applied, period: draftPeriod }))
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

      <div aria-busy={loading}>
        {loading ? (
          <Skeletonize>{skeletonNode}</Skeletonize>
        ) : nothingToShow ? (
          filters.q && filters.period !== "all" ? (
            <div className={styles.noMatchBox}>
              <p className={styles.noMatchTitle}>No orders matching &ldquo;{filters.q}&rdquo; in {periodLabel.toLowerCase()}</p>
              <p className={styles.noMatchSub}>Search across all your past orders to find older purchases.</p>
              <div className={styles.noMatchActions}>
                <Button type="button" variant="primary" onClick={() => go({ period: "all", status: "all" })}>
                  Search in all-time orders
                </Button>
                <Button type="button" variant="outline" onClick={() => { setQuery(""); go({ q: "" }) }}>
                  Clear search
                </Button>
              </div>
            </div>
          ) : filters.status === "all" && !filters.q ? (
            emptyPeriodNode
          ) : (
            emptyTabNode
          )
        ) : (
          <>
            {data.orders.length > 0 && <MyOrdersList key={myOrdersSignature(filters)} initialOrders={data.orders} total={data.total} filters={filters} />}
            {data.outside.length > 0 && (
              <section className={styles.outsideGroup} aria-labelledby="orders-outside-period">
                <h3 id="orders-outside-period" className={styles.outsideTitle}>
                  {data.orders.length === 0 ? `No orders in ${periodLabel}. ` : ""}Still in progress, placed on other dates
                </h3>
                <ul className={styles.ordersList}>
                  {data.outside.map((o) => (
                    <li key={o.id}>
                      <MyOrderCard o={o} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
