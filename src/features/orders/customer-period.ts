/**
 * Date window for the customer's "My orders" list (all dates are India time).
 * Default is the last 3 months, like Amazon / Flipkart.
 * URL: `/account/orders?period=30d|3m|6m|all|YYYY|YYYY-MM` (a whole year, or one particular month).
 * Years and months are generated from `today`, so next year they roll forward by themselves.
 * Pure functions: callers pass `today` (an IST day key) so nothing reads the clock here.
 */

export type CustomerPeriodOption = { value: string; label: string }
export type CustomerMonthOption = { value: string; label: string; disabled: boolean }

export type CustomerPeriod = {
  /** Normalised value: "30d" | "3m" | "6m" | "all" | "YYYY" | "YYYY-MM". */
  value: string
  label: string
  /** Inclusive start, null = no lower bound. */
  startIso: string | null
  /** Exclusive end, null = no upper bound. */
  endIso: string | null
}

export const DEFAULT_CUSTOMER_PERIOD = "3m"
/** How many calendar years the picker offers (current year + the ones before it). */
export const CUSTOMER_YEAR_SPAN = 5

const IST_OFFSET = "+05:30"
const YEAR = /^\d{4}$/
const YEAR_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/
const MIN_YEAR = 2000
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const startOfDayIso = (ymd: string) => new Date(`${ymd}T00:00:00${IST_OFFSET}`).toISOString()
const pad2 = (n: number) => String(n).padStart(2, "0")

function minusDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
}

/** Same day-of-month `months` ago, clamped to the month's last day (31 May − 3 months = 28/29 Feb). */
function minusMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number)
  const first = new Date(Date.UTC(y, m - 1 - months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, lastDay))
  return first.toISOString().slice(0, 10)
}

/** Quick rolling ranges shown first in the filter popup. */
export function customerQuickPeriods(): CustomerPeriodOption[] {
  return [
    { value: "30d", label: "Last 30 days" },
    { value: "3m", label: "Last 3 months" },
    { value: "6m", label: "Last 6 months" },
    { value: "all", label: "All time" },
  ]
}

/** Years for the picker, newest first: the current year and the 4 before it (plus `selected` if it is older). */
export function customerYearOptions(today: string, selected?: string): string[] {
  const year = Number(today.slice(0, 4))
  const years = Array.from({ length: CUSTOMER_YEAR_SPAN }, (_, i) => year - i)
  const picked = Number(selected?.slice(0, 4))
  if (selected && YEAR.test(selected.slice(0, 4)) && picked >= MIN_YEAR && picked <= year && !years.includes(picked)) years.push(picked)
  return years.sort((a, b) => b - a).map(String)
}

/** The 12 months of one year; months after the current month are disabled. */
export function customerMonthOptions(today: string, year: string): CustomerMonthOption[] {
  const thisMonth = today.slice(0, 7)
  return MONTH_NAMES.map((name, i) => {
    const value = `${year}-${pad2(i + 1)}`
    return { value, label: name.slice(0, 3), disabled: value > thisMonth }
  })
}

export function resolveCustomerPeriod(input: { period?: string }, today: string): CustomerPeriod {
  const raw = input.period
  const year = Number(today.slice(0, 4))

  if (raw === "all") return { value: "all", label: "All time", startIso: null, endIso: null }
  if (raw === "30d") return { value: "30d", label: "Last 30 days", startIso: startOfDayIso(minusDays(today, 30)), endIso: null }
  if (raw === "6m") return { value: "6m", label: "Last 6 months", startIso: startOfDayIso(minusMonths(today, 6)), endIso: null }
  if (raw && YEAR.test(raw) && Number(raw) >= MIN_YEAR && Number(raw) <= year) {
    return { value: raw, label: raw, startIso: startOfDayIso(`${raw}-01-01`), endIso: startOfDayIso(`${Number(raw) + 1}-01-01`) }
  }
  const ym = raw ? YEAR_MONTH.exec(raw) : null
  if (ym && Number(ym[1]) >= MIN_YEAR && raw! <= today.slice(0, 7)) {
    const y = Number(ym[1])
    const m = Number(ym[2])
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`
    return { value: raw!, label: `${MONTH_NAMES[m - 1]} ${y}`, startIso: startOfDayIso(`${raw}-01`), endIso: startOfDayIso(next) }
  }
  return { value: "3m", label: "Last 3 months", startIso: startOfDayIso(minusMonths(today, 3)), endIso: null }
}
