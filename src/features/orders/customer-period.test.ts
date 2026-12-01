import { describe, expect, it } from "vitest"
import { customerMonthOptions, customerQuickPeriods, customerYearOptions, DEFAULT_CUSTOMER_PERIOD, resolveCustomerPeriod } from "./customer-period"

describe("resolveCustomerPeriod", () => {
  it("defaults to the last 3 months (IST start of day)", () => {
    const p = resolveCustomerPeriod({}, "2026-12-01")
    expect(p.value).toBe(DEFAULT_CUSTOMER_PERIOD)
    expect(p.label).toBe("Last 3 months")
    expect(p.startIso).toBe("2026-08-31T18:30:00.000Z") // 1 Sep 00:00 IST
    expect(p.endIso).toBeNull()
  })
  it("clamps the day when the month is shorter (31 May − 3 months = 28 Feb)", () => {
    expect(resolveCustomerPeriod({}, "2026-05-31").startIso).toBe("2026-02-27T18:30:00.000Z")
  })
  it("handles year rollover (31 Jan − 6 months)", () => {
    expect(resolveCustomerPeriod({ period: "6m" }, "2026-01-31").startIso).toBe("2025-07-30T18:30:00.000Z")
  })
  it("last 30 days", () => {
    expect(resolveCustomerPeriod({ period: "30d" }, "2026-12-01").startIso).toBe("2026-10-31T18:30:00.000Z")
  })
  it("a calendar year is a bounded window", () => {
    const p = resolveCustomerPeriod({ period: "2025" }, "2026-12-01")
    expect(p.startIso).toBe("2024-12-31T18:30:00.000Z")
    expect(p.endIso).toBe("2025-12-31T18:30:00.000Z")
  })
  it("one particular month (May 2025) is bounded to that month in IST", () => {
    const p = resolveCustomerPeriod({ period: "2025-05" }, "2026-12-01")
    expect(p.value).toBe("2025-05")
    expect(p.label).toBe("May 2025")
    expect(p.startIso).toBe("2025-04-30T18:30:00.000Z")
    expect(p.endIso).toBe("2025-05-31T18:30:00.000Z")
  })
  it("December rolls into the next year", () => {
    const p = resolveCustomerPeriod({ period: "2025-12" }, "2026-12-01")
    expect(p.endIso).toBe("2025-12-31T18:30:00.000Z")
  })
  it("the running month is allowed, a later month is not", () => {
    expect(resolveCustomerPeriod({ period: "2026-12" }, "2026-12-01").value).toBe("2026-12")
    expect(resolveCustomerPeriod({ period: "2027-01" }, "2026-12-01").value).toBe("3m")
  })
  it("all time has no bounds", () => {
    expect(resolveCustomerPeriod({ period: "all" }, "2026-12-01")).toMatchObject({ startIso: null, endIso: null })
  })
  it("falls back to the default for junk, impossible months or future years", () => {
    for (const period of ["abc", "1999", "2099", "3M", "", "2025-13", "2025-00", "1999-05"]) {
      expect(resolveCustomerPeriod({ period }, "2026-12-01").value).toBe("3m")
    }
  })
})

describe("picker options roll forward with the date", () => {
  it("quick ranges", () => {
    expect(customerQuickPeriods().map((o) => o.value)).toEqual(["30d", "3m", "6m", "all"])
  })
  it("years: current year + 4 before it, newest first", () => {
    expect(customerYearOptions("2026-12-01")).toEqual(["2026", "2025", "2024", "2023", "2022"])
    expect(customerYearOptions("2027-01-02")).toEqual(["2027", "2026", "2025", "2024", "2023"])
  })
  it("keeps an older selected year available", () => {
    expect(customerYearOptions("2026-12-01", "2019-03")).toEqual(["2026", "2025", "2024", "2023", "2022", "2019"])
  })
  it("months of the current year are disabled after the current month", () => {
    const m = customerMonthOptions("2026-05-10", "2026")
    expect(m).toHaveLength(12)
    expect(m[4]).toMatchObject({ value: "2026-05", label: "May", disabled: false })
    expect(m[5].disabled).toBe(true)
    expect(customerMonthOptions("2026-05-10", "2025").every((x) => !x.disabled)).toBe(true)
  })
})
