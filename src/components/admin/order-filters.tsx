"use client"

import { CalendarIcon, CheckIcon, RotateCcwIcon, SlidersHorizontalIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { LIMITS } from "@/lib/validation"
import { useEffect, useOptimistic, useRef, useState, type ReactNode } from "react"
import { OrdersTable } from "@/components/admin/orders-table"
import { SearchField, SelectField, type SelectOption } from "@/components/form"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import { Skeletonize } from "@/components/shared/skeletonize"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { orderMonthOptions, orderPeriodLabel, orderPeriodShortcuts, orderYearOptions, resolveOrderPeriod } from "@/features/orders/dashboard-range"
import { useFilterNavigation } from "@/hooks/use-filter-navigation"
import { PLACEHOLDER_TODAY, placeholderOrders } from "@/features/orders/placeholders"
import type { OrderFilterCounts, ReturnViewCounts } from "@/features/orders/admin-queries"
import { isOrderView, ORDER_VIEWS, RETURN_VIEWS } from "@/features/orders/views"
import { ORDER_STATUSES, STATUS_META } from "@/features/orders/types"
import { cn } from "@/lib/utils"
import styles from "./admin-orders.module.css"

/** The kinds of work inside "Needs action", as one-tap queues. */
const QUEUE_VIEWS = ["to-verify", "to-ship", "return-requests", "returns-to-receive", "return-refund-pending"] as const
const isQueueView = (v: string | null): boolean => v === "needs-action" || (QUEUE_VIEWS as readonly string[]).includes(v ?? "")

/** Same normalisation as the server page, so a Link click knows when the server has sent the page it asked for. */
const signatureOf = (f: { view?: string; status?: string; payment?: string; q?: string; year?: string; month?: string }) =>
  [
    f.view && isOrderView(f.view) ? f.view : "",
    f.status && f.status !== "all" ? f.status : "",
    f.payment && f.payment !== "all" ? f.payment : "",
    f.q?.trim() ?? "",
    f.year ?? "",
    f.month ?? "",
  ].join("|")

/** Placeholder rows shown while the list reloads. */
const ORDERS_SKELETON_ROWS = 20

type Filters = { status?: string; payment?: string; view?: string; q?: string; year?: string; month?: string; today?: string }

/**
 * Filters + results for the admin orders list.
 * - Dropdowns & quick queues switch instantly (optimistic), so the next filter can be chosen straight away; the last pick wins.
 * - While the server list reloads, a skeleton replaces it (no top progress bar: that is for page changes).
 * - `children` is the server-rendered list.
 */
export function OrdersBrowser({
  children,
  returnCounts,
  filterCounts,
  total,
  ...current
}: Filters & { children: ReactNode; returnCounts?: ReturnViewCounts; filterCounts?: OrderFilterCounts; total?: number }) {
  const { loading, navigate, expect } = useFilterNavigation(signatureOf(current))
  const [applied, setApplied] = useOptimistic<Filters, Filters>(current, (state, next) => ({ ...state, ...next }))
  const [query, setQuery] = useState(current.q ?? "")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [draft, setDraft] = useState({ status: "all", payment: "all", returns: "none", year: "all", month: "all" })
  // Searches this box sent that the server has not answered yet. An answer for one of them must never overwrite
  // what the admin typed since (typing "red saree" then going back to "red" used to snap back to "red saree").
  const sentQueries = useRef<string[]>([])
  useEffect(() => {
    const serverQ = current.q ?? ""
    const sent = sentQueries.current.indexOf(serverQ)
    if (sent !== -1) {
      sentQueries.current.splice(0, sent + 1)
      return
    }
    // the URL changed from outside (browser Back, a link): follow it
    setQuery(serverQ)
  }, [current.q])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const today = current.today ?? PLACEHOLDER_TODAY
  // "All orders" means all time: a year or month only applies when the admin picks one
  const period = resolveOrderPeriod({ year: applied.year ?? "all", month: applied.month }, today)

  /** The URL (and what the server will send back) for `next` applied on top of the current filters. */
  const targetFor = (next: Filters, replace = false) => {
    const merged: Filters = { ...applied, ...next }
    // picking a status/payment/date filter leaves any dashboard "view"; picking a view replaces status/payment
    // (replace = the filter popup sets every field at once, so nothing is cleared implicitly)
    if (!replace) {
      if (next.status !== undefined || next.payment !== undefined || next.year !== undefined || next.month !== undefined) {
        // narrowing the Needs action list keeps you on it; anywhere else it leaves the queue view
        if (merged.view !== "needs-action") merged.view = undefined
      }
      if (next.view !== undefined) {
        merged.status = undefined
        merged.payment = undefined
      }
    }
    const resolved = resolveOrderPeriod({ year: merged.year, month: merged.month }, today)
    const sp = new URLSearchParams()
    if (merged.view && isOrderView(merged.view)) sp.set("view", merged.view)
    // "All orders" is explicit in the URL: a bare /admin/orders opens the Needs-action queue when there is work
    else sp.set("tab", "all")
    if (merged.status && merged.status !== "all") sp.set("status", merged.status)
    if (merged.payment && merged.payment !== "all") sp.set("payment", merged.payment)
    if (merged.q?.trim()) sp.set("q", merged.q.trim())
    if (resolved.year !== "all") {
      sp.set("year", resolved.year)
      sp.set("month", resolved.month)
    }
    const full: Filters = { ...merged, year: resolved.year, month: resolved.month }
    return { url: `/admin/orders${sp.size ? `?${sp}` : ""}`, applied: full, signature: signatureOf(full) }
  }
  const go = (next: Filters, options?: { quiet?: boolean }) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const target = targetFor(next)
    if (next.q !== undefined) sentQueries.current.push(next.q.trim())
    navigate(target.url, () => setApplied(target.applied), { quiet: options?.quiet })
  }
  const goRef = useRef(go)
  useEffect(() => {
    goRef.current = go
  })

  // Search as you type: wait for a short pause (and at least 2 characters, or empty to clear), then update the list.
  useEffect(() => {
    const rawTyped = query.trim()
    if (rawTyped.length === 1) return
    const effective = rawTyped.length >= 2 ? rawTyped : ""
    if (effective === (applied.q ?? "").trim()) return
    const timer = setTimeout(() => {
      timerRef.current = null
      goRef.current({ q: effective }, { quiet: true })
    }, 350)
    timerRef.current = timer
    return () => {
      clearTimeout(timer)
      timerRef.current = null
    }
  }, [query, applied.q])

  const view = isOrderView(applied.view) ? applied.view : null
  // status / payment / period narrow "All orders" and "Needs action > Everything"; a specific queue is its own filter
  const narrowable = !view || view === "needs-action"
  const status = view === "to-ship" ? "to-ship" : narrowable ? (applied.status ?? "all") : "all"
  const payment = view === "to-verify" ? "submitted" : narrowable ? (applied.payment ?? "all") : "all"
  const returnView = view && (RETURN_VIEWS as readonly string[]).includes(view) ? view : "none"

  const sc = filterCounts?.status
  const activeOrderCount = sc ? sc.pending + sc.confirmed + sc.packed : 0
  const toShipCount = sc ? sc.confirmed + sc.packed : undefined
  const statusOptions: SelectOption[] = [
    {
      value: "all",
      label: "All",
      badge: activeOrderCount > 0 ? String(activeOrderCount) : undefined,
      tone: activeOrderCount > 0 ? "attention" : "default",
    },
    {
      value: "to-ship",
      label: "Ready to ship",
      badge: toShipCount !== undefined ? String(toShipCount) : undefined,
      tone: (toShipCount ?? 0) > 0 ? "attention" : "default",
    },
    ...ORDER_STATUSES.map((s): SelectOption => {
      const c = sc?.[s]
      const isActionable = (s === "pending" || s === "confirmed" || s === "packed") && (c ?? 0) > 0
      return {
        value: s,
        label: STATUS_META[s].label,
        badge: c !== undefined ? String(c) : undefined,
        tone: isActionable ? "attention" : "default",
      }
    }),
  ]

  const pc = filterCounts?.payment
  const paymentAttentionCount = pc ? pc.submitted + pc.failed + pc.pending + pc["refund-due"] : 0
  const paymentOptions: SelectOption[] = [
    {
      value: "all",
      label: "Any",
      badge: paymentAttentionCount > 0 ? String(paymentAttentionCount) : undefined,
      tone: paymentAttentionCount > 0 ? "attention" : "default",
    },
    { value: "submitted", label: "To verify", badge: pc ? String(pc.submitted) : undefined, tone: (pc?.submitted ?? 0) > 0 ? "attention" : "default" },
    { value: "failed", label: "Rejected", badge: pc ? String(pc.failed) : undefined, tone: (pc?.failed ?? 0) > 0 ? "attention" : "default" },
    { value: "pending", label: "Awaiting payment", badge: pc ? String(pc.pending) : undefined, tone: (pc?.pending ?? 0) > 0 ? "attention" : "default" },
    { value: "paid", label: "Paid", badge: pc ? String(pc.paid) : undefined },
    { value: "refund-due", label: "Refund due", badge: pc ? String(pc["refund-due"]) : undefined, tone: (pc?.["refund-due"] ?? 0) > 0 ? "attention" : "default" },
    { value: "refunded", label: "Refunded", badge: pc ? String(pc.refunded) : undefined },
  ]

  const rc = filterCounts?.returns ?? returnCounts
  const returnAttentionCount = rc ? rc["return-requests"] + rc["returns-to-receive"] + rc["return-refund-pending"] : 0
  const returnOptions: SelectOption[] = [
    {
      value: "none",
      label: "All",
      badge: returnAttentionCount > 0 ? String(returnAttentionCount) : undefined,
      tone: returnAttentionCount > 0 ? "attention" : "default",
    },
    ...RETURN_VIEWS.map((v): SelectOption => {
      const count = rc?.[v]
      const needsAction = v !== "returns-refunded" && (count ?? 0) > 0
      return {
        value: v,
        label: ORDER_VIEWS[v].label,
        badge: count !== undefined ? String(count) : undefined,
        tone: needsAction ? "attention" : "default",
      }
    }),
  ]

  const inQueue = isQueueView(view)
  // the Needs action number follows the filters in force (period / status / payment), so it never disagrees with the list
  const needsActionCount = filterCounts?.needsActionMatching ?? filterCounts?.needsAction
  // The queue counts are all-time. While a period / status / payment filter narrows "Everything", a count that
  // disagrees with the list below it is wrong: show the list total on "Everything" and no per-queue numbers.
  const narrowedQueue = view === "needs-action" && (period.year !== "all" || status !== "all" || payment !== "all")
  const queueTabs: { view: string; label: string; count: number | undefined }[] = narrowedQueue
    ? [
        { view: "needs-action", label: "Everything", count: total },
        ...QUEUE_VIEWS.map((v) => ({ view: v as string, label: ORDER_VIEWS[v].label, count: undefined })),
      ]
    : [
        { view: "needs-action", label: "Everything", count: needsActionCount },
        ...QUEUE_VIEWS.map((v) => ({
          view: v as string,
          label: ORDER_VIEWS[v].label,
          count: v === "to-verify" ? (pc?.submitted ?? 0) : v === "to-ship" ? (toShipCount ?? 0) : (rc?.[v] ?? 0),
        })).filter((t) => (t.count ?? 0) > 0 || t.view === view),
      ]

  const periodLabel = orderPeriodLabel(period.year, period.month)
  const periodChanged = period.year !== "all"
  const labelOf = (options: SelectOption[], value: string) => options.find((o) => o.value === value)?.label ?? value
  type ChipKey = "period" | "status" | "payment" | "returns"
  // Picking a queue tab (To pack & ship, a return stage...) is choosing WHICH work to see, not applying a filter:
  // no chip, no "Clear all". Chips exist only where filters narrow the list (All orders, Needs action > Everything).
  const showNarrowing = !inQueue || view === "needs-action"
  const filterChips: { key: ChipKey; label: string }[] = [
    ...(showNarrowing && periodChanged ? [{ key: "period" as const, label: periodLabel }] : []),
    ...(showNarrowing && status !== "all" ? [{ key: "status" as const, label: `Status: ${labelOf(statusOptions, status)}` }] : []),
    ...(showNarrowing && payment !== "all" ? [{ key: "payment" as const, label: `Payment: ${labelOf(paymentOptions, payment)}` }] : []),
    ...(!inQueue && returnView !== "none" ? [{ key: "returns" as const, label: `Returns: ${labelOf(returnOptions, returnView)}` }] : []),
  ]
  const removeChip = (key: ChipKey) => {
    if (key === "period") go({ year: "all", month: "all" })
    // a queue view (ready to ship / to verify / a return stage) is not a plain status or payment value
    else if (view && view !== "needs-action") go({ view: "", status: "all", payment: "all" })
    else go(key === "status" ? { status: "all" } : { payment: "all" })
  }
  const hasActiveFilters = filterChips.length > 0 || (showNarrowing && Boolean(applied.q?.trim()))

  const openFilters = () => {
    setDraft({ status: narrowable ? status : "all", payment: narrowable ? payment : "all", returns: returnView, year: period.year, month: period.month })
    setFiltersOpen(true)
  }
  const draftPeriod = { year: draft.year, month: draft.month }
  const draftTarget = targetFor(
    inQueue
      ? { view: "needs-action", status: draft.status, payment: draft.payment, ...draftPeriod }
      : draft.returns !== "none"
      ? { view: draft.returns, status: undefined, payment: undefined, ...draftPeriod }
      : draft.status === "to-ship"
        ? { view: "to-ship", status: undefined, payment: undefined, ...draftPeriod }
        : { view: undefined, status: draft.status, payment: draft.payment, ...draftPeriod },
    true
  )
  const draftIsDefault = draft.status === "all" && draft.payment === "all" && (inQueue || draft.returns === "none") && draft.year === "all"
  const shortcuts = orderPeriodShortcuts(today)

  return (
    <div>
      <div className={cn("adminCard", styles.browserCard)}>
        <div className={styles.toolbarTop}>
          {/* Needs action = every order waiting on the admin, any date. All orders = everything, all time. */}
          <div className={styles.scopeTabs}>
            <SegmentedTabs
              layout="inline"
              surface="primary"
              ariaLabel="Orders scope"
              value={inQueue ? "needs" : "all"}
              onChange={(v) => go(v === "needs" ? { view: "needs-action" } : { view: "", status: "all", payment: "all" })}
              items={[
                { value: "needs", label: "Needs action", count: needsActionCount, attention: (needsActionCount ?? 0) > 0 },
                { value: "all", label: "All orders" },
              ]}
            />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              go({ q: query })
            }}
            className={styles.toolbarSearch}
            role="search"
          >
            <SearchField
              label="Search orders"
              maxLength={LIMITS.orderSearch.max}
              fieldSize="md"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => {
                setQuery("")
                go({ q: "" })
              }}
              placeholder="Search orders…"
              title="Search by order code, phone, customer name or UTR"
            />
          </form>
          {(
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              onClick={openFilters}
              className={cn(styles.toolbarBtn, filterChips.length > 0 && styles.toolbarBtnActive)}
            >
              <SlidersHorizontalIcon className={styles.iconSm} aria-hidden />
              <span>Filters</span>
              {filterChips.length > 0 && <span className={styles.filterCountBadge}>{filterChips.length}</span>}
            </button>
          )}
        </div>

        {inQueue ? (
          filterCounts?.needsAction === 0 ? (
            <p className={styles.allClearNote}>You are all caught up: no order is waiting for you.</p>
          ) : (
            <SegmentedTabs
              variant="underline"
              ariaLabel="Kind of work"
              value={view ?? "needs-action"}
              onChange={(v) => go({ view: v })}
              items={queueTabs.map((t) => ({ value: t.view, label: t.label, count: t.count }))}
            />
          )
        ) : null}

        {hasActiveFilters && (
              <div className={styles.filterChips} role="group" aria-label="Applied filters">
                {/* the chips scroll sideways on ONE line; Clear all stays put on the right */}
                <div className={styles.filterChipsScroll}>
                  {filterChips.map((c) => (
                    <span key={c.key} className={styles.filterChip}>
                      {c.key === "period" && <CalendarIcon className={styles.iconXs} aria-hidden />}
                      {c.label}
                      <button type="button" onClick={() => removeChip(c.key)} aria-label={`Remove filter: ${c.label}`} className={styles.filterChipRemove}>
                        <XIcon className={styles.iconXs} aria-hidden />
                      </button>
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className={styles.resetFilterBtn}
                  onClick={() => {
                    setQuery("")
                    go({ view: inQueue ? "needs-action" : "", status: "all", payment: "all", q: "", year: "all", month: "all" })
                  }}
                >
                  <RotateCcwIcon className={styles.iconXs} aria-hidden /> Clear all
                </button>
              </div>
            )}
        {periodChanged && ((view && view !== "needs-action") || Boolean(applied.q?.trim())) && (
              <p className={styles.outsideNote} role="status">
                The period filter ({periodLabel}) does not apply here:{view && view !== "needs-action" ? "this queue lists" : "search covers"} orders from all dates.
              </p>
            )}
        {(filterCounts?.needsActionOutsidePeriod ?? 0) > 0 && !view && (
              <p className={styles.outsideNote} role="status">
                {filterCounts?.needsActionOutsidePeriod} order{filterCounts?.needsActionOutsidePeriod === 1 ? "" : "s"} outside this period still need your action.
                <button type="button" className={styles.outsideNoteLink} onClick={() => go({ view: "needs-action" })}>
                  Show them
                </button>
              </p>
            )}
      </div>

      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DialogContent mobileFullScreen drawer>
          <DialogHeader>
            <DialogTitle>Filter orders</DialogTitle>
            <DialogDescription>Narrow the list by period, status, payment or return stage.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className={styles.filterDialogStack}>
              <section aria-labelledby="orders-filter-period" className={styles.filterSection}>
                <h3 id="orders-filter-period" className={styles.filterSectionTitle}>Period</h3>
                <div className={styles.periodChips} role="group" aria-label="Quick periods">
                  {shortcuts.map((sc) => {
                    const selected = draft.year === sc.year && draft.month === sc.month
                    return (
                      <button
                        key={sc.key}
                        type="button"
                        aria-pressed={selected}
                        className={cn(styles.periodChip, selected && styles.periodChipSelected)}
                        onClick={() => setDraft((d) => ({ ...d, year: sc.year, month: sc.month }))}
                      >
                        {sc.label}
                      </button>
                    )
                  })}
                </div>
                <div className={styles.filterDialogPair}>
                  <SelectField
                    label="Financial year"
                    fieldSize="md"
                    noErrorSpace
                    value={draft.year}
                    onValueChange={(y) => setDraft((d) => ({ ...d, year: y, month: "all" }))}
                    options={orderYearOptions(today, draft.year)}
                  />
                  <SelectField
                    label="Month"
                    fieldSize="md"
                    noErrorSpace
                    disabled={draft.year === "all"}
                    value={draft.month}
                    onValueChange={(m) => setDraft((d) => ({ ...d, month: m }))}
                    options={orderMonthOptions(today, draft.year)}
                  />
                </div>
              </section>
              <SelectField
                label="Order status"
                fieldSize="md"
                noErrorSpace
                disabled={!inQueue && draft.returns !== "none"}
                value={draft.status}
                onValueChange={(v) => setDraft((d) => ({ ...d, status: v }))}
                options={inQueue ? statusOptions.filter((o) => o.value !== "to-ship") : statusOptions}
              />
              <SelectField
                label="Payment"
                fieldSize="md"
                noErrorSpace
                disabled={!inQueue && (draft.returns !== "none" || draft.status === "to-ship")}
                value={draft.payment}
                onValueChange={(v) => setDraft((d) => ({ ...d, payment: v }))}
                options={paymentOptions}
              />
              {!inQueue && (
                <SelectField
                  label="Returns"
                  fieldSize="md"
                  noErrorSpace
                  hint="Picking a return stage replaces the status and payment filters."
                  value={draft.returns}
                  onValueChange={(v) => setDraft((d) => ({ ...d, returns: v }))}
                  options={returnOptions}
                />
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <div className={styles.footerActions}>
              <Button
                type="button"
                variant="outline"
                disabled={draftIsDefault}
                className={styles.pillBtn}
                onClick={() => setDraft({ status: "all", payment: "all", returns: "none", year: "all", month: "all" })}
              >
                <RotateCcwIcon className={styles.iconSm} aria-hidden /> Clear
              </Button>
              {/* A real <Link>: the dialog's history handling knows link navigations and won't call history.back() over them. */}
              <Link
                href={draftTarget.url}
                className={cn(buttonVariants(), styles.pillBtn)}
                onClick={() => {
                  expect(draftTarget.signature)
                  setFiltersOpen(false)
                }}
              >
                <CheckIcon className={styles.iconSm} aria-hidden /> Show results
              </Link>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div aria-busy={loading}>{loading ? <Skeletonize><OrdersTable orders={placeholderOrders(ORDERS_SKELETON_ROWS)} /></Skeletonize> : children}</div>
    </div>
  )
}
