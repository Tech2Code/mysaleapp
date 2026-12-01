"use client"

import { RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import { LIMITS } from "@/lib/validation"
import { useRouter } from "next/navigation"
import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react"
import { OrdersTable } from "@/components/admin/orders-table"
import { SearchField, SelectField, type SelectOption } from "@/components/form"
import { Skeletonize } from "@/components/shared/skeletonize"
import { Button } from "@/components/ui/button"
import { fyYearOf, orderMonthOptions, orderYearOptions, resolveOrderPeriod } from "@/features/orders/dashboard-range"
import { PLACEHOLDER_TODAY, placeholderOrders } from "@/features/orders/placeholders"
import type { OrderFilterCounts, ReturnViewCounts } from "@/features/orders/admin-queries"
import { isOrderView, ORDER_VIEWS, RETURN_VIEWS } from "@/features/orders/views"
import { ORDER_STATUSES, STATUS_META } from "@/features/orders/types"
import { cn } from "@/lib/utils"
import styles from "./admin-orders.module.css"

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
  ...current
}: Filters & { children: ReactNode; returnCounts?: ReturnViewCounts; filterCounts?: OrderFilterCounts }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [applied, setApplied] = useOptimistic<Filters, Filters>(current, (state, next) => ({ ...state, ...next }))
  const [query, setQuery] = useState(current.q ?? "")
  const [prevServerQ, setPrevServerQ] = useState(current.q ?? "")
  const [mobileOpen, setMobileOpen] = useState(false)
  if ((current.q ?? "") !== prevServerQ) {
    setPrevServerQ(current.q ?? "")
    setQuery(current.q ?? "")
  }
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const today = current.today ?? PLACEHOLDER_TODAY
  const currentFy = String(fyYearOf(today))
  const currentYm = today.slice(0, 7)
  const period = resolveOrderPeriod({ year: applied.year, month: applied.month }, today)
  const yearOptions = orderYearOptions(today, period.year)
  const monthOptions = orderMonthOptions(today, period.year)

  const go = (next: Filters) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const merged: Filters = { ...applied, ...next }
    // picking a status/payment/date filter leaves any dashboard "view"; picking a view replaces status/payment
    if (next.status !== undefined || next.payment !== undefined || next.year !== undefined || next.month !== undefined) {
      merged.view = undefined
    }
    if (next.view !== undefined) {
      merged.status = undefined
      merged.payment = undefined
    }
    const resolved = resolveOrderPeriod({ year: merged.year, month: merged.month }, today)
    const sp = new URLSearchParams()
    if (merged.view && isOrderView(merged.view)) sp.set("view", merged.view)
    if (merged.status && merged.status !== "all") sp.set("status", merged.status)
    if (merged.payment && merged.payment !== "all") sp.set("payment", merged.payment)
    if (merged.q?.trim()) sp.set("q", merged.q.trim())
    if (resolved.year !== currentFy || resolved.month !== currentYm) {
      sp.set("year", resolved.year)
      if (resolved.year !== "all") sp.set("month", resolved.month)
    }
    startTransition(() => {
      setApplied({ ...merged, year: resolved.year, month: resolved.month })
      router.push(`/admin/orders${sp.size ? `?${sp}` : ""}`)
    })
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
      goRef.current({ q: effective })
    }, 350)
    timerRef.current = timer
    return () => {
      clearTimeout(timer)
      timerRef.current = null
    }
  }, [query, applied.q])

  const view = isOrderView(applied.view) ? applied.view : null
  const status = view === "to-ship" ? "to-ship" : view ? "all" : (applied.status ?? "all")
  const payment =
    view === "to-verify"
      ? "submitted"
      : view
        ? "all"
        : (applied.payment ?? "all")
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

  const activeCategoryFilterCount =
    (status !== "all" ? 1 : 0) +
    (payment !== "all" ? 1 : 0) +
    (returnView !== "none" ? 1 : 0)

  const hasActiveFilters =
    activeCategoryFilterCount > 0 ||
    Boolean(applied.q?.trim()) ||
    period.year !== currentFy ||
    period.month !== currentYm

  return (
    <div>
      <div className={cn("adminCard", styles.browserCard)}>
        {/* Row 1: Search + Mobile Filter Toggle + Financial Year & Month */}
        <div className={styles.topFilterRow}>
          <form

            onSubmit={(e) => {
              e.preventDefault()
              go({ q: query })
            }}
            className={styles.searchForm}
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
              placeholder="Search code, phone, name or UTR…"
            />
          </form>

          {/* Mobile-only filter toggle for Status / Payment / Returns */}
          <button

            type="button"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className={cn(
              styles.mobileFilterToggle,
              (activeCategoryFilterCount > 0 || mobileOpen) && styles.mobileFilterToggleActive
            )}
          >
            <SlidersHorizontalIcon className={styles.iconSm} aria-hidden />
            <span>Filters</span>
            {activeCategoryFilterCount > 0 && (
              <span className={styles.filterCountBadge}>
                {activeCategoryFilterCount}
              </span>
            )}
          </button>

          <div

            className={styles.periodSelectGroup}
          >
            <SelectField
              label="Financial year"
              hideLabel
              activeFilter={period.year !== currentFy}
              fieldSize="md"
              noErrorSpace
              containerClassName={styles.selectWidth36}
              value={period.year}
              onValueChange={(y) => go({ year: y, month: y === currentFy ? currentYm : "all" })}
              options={yearOptions}
            />
            <SelectField
              label="Month"
              hideLabel
              activeFilter={period.month !== currentYm}
              fieldSize="md"
              noErrorSpace
              disabled={period.year === "all"}
              containerClassName={styles.selectWidth44}
              value={period.month}
              onValueChange={(m) => go({ month: m })}
              options={monthOptions}
            />
          </div>
        </div>

        {/* Row 2: Status / Payment / Returns Dropdowns + Reset */}
        <div

          className={cn(styles.bottomFilterRow, mobileOpen && styles.bottomFilterRowOpen)}
        >
          <SelectField
            label="Order status"
            hideLabel
            prefix="Status:"
            activeFilter={status !== "all"}
            fieldSize="md"
            noErrorSpace
            containerClassName={styles.selectWidth44}
            value={status}
            onValueChange={(s) => go(s === "to-ship" ? { view: "to-ship" } : { status: s })}
            options={statusOptions}
          />
          <SelectField
            label="Payment status"
            hideLabel
            prefix="Payment:"
            activeFilter={payment !== "all"}
            fieldSize="md"
            noErrorSpace
            containerClassName={styles.selectWidth44}
            value={payment}
            onValueChange={(p) => go({ payment: p })}
            options={paymentOptions}
          />
          <SelectField
            label="Return status"
            hideLabel
            prefix="Returns:"
            activeFilter={returnView !== "none"}
            fieldSize="md"
            noErrorSpace
            containerClassName={styles.selectSpan2Width52}
            value={returnView}
            onValueChange={(v) => go(v === "none" ? { view: "", status: "all", payment: "all" } : { view: v })}
            options={returnOptions}
          />

          {hasActiveFilters && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setQuery("")
                setMobileOpen(false)
                go({ view: "", status: "all", payment: "all", q: "", year: currentFy, month: currentYm })
              }}
              className={styles.resetFilterBtn}
            >
              <RotateCcwIcon className={styles.iconSm} aria-hidden /> Reset
            </Button>
          )}
        </div>
      </div>

      <div aria-busy={pending}>{pending ? <Skeletonize><OrdersTable orders={placeholderOrders(ORDERS_SKELETON_ROWS)} /></Skeletonize> : children}</div>
    </div>
  )
}
