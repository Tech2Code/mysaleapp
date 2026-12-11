import { describe, expect, it } from "vitest"
import { cleanOrderSearch, myOrdersHref, myOrdersSignature, parseMyOrdersFilters } from "./my-orders-filters"

const TODAY = "2026-12-11"

describe("parseMyOrdersFilters", () => {
  it("defaults to the last 3 months, all statuses, no search", () => {
    expect(parseMyOrdersFilters({}, TODAY)).toEqual({ period: "3m", status: "all", q: "", today: TODAY })
  })
  it("falls back on an unknown status or period", () => {
    const f = parseMyOrdersFilters({ status: "hacked", period: "nonsense" }, TODAY)
    expect(f.status).toBe("all")
    expect(f.period).toBe("3m")
  })
  it("keeps a valid status, period and search", () => {
    expect(parseMyOrdersFilters({ status: "refund", period: "2025", q: "red saree" }, TODAY)).toMatchObject({ status: "refund", period: "2025", q: "red saree" })
  })
})

describe("cleanOrderSearch", () => {
  it("strips characters that mean something in a PostgREST filter", () => {
    expect(cleanOrderSearch("a,b.c(d)%e*")).toBe("a b c d e")
  })
  it("collapses spaces and keeps letters, digits and hyphens", () => {
    expect(cleanOrderSearch("  KK-1234   शाल ")).toBe("KK-1234 शाल")
  })
})

describe("myOrdersHref / signature", () => {
  it("omits defaults and round-trips the rest", () => {
    expect(myOrdersHref({ period: "3m", status: "all", q: "" })).toBe("/account/orders")
    expect(myOrdersHref({ period: "all", status: "active", q: "tawa" })).toBe("/account/orders?period=all&status=active&q=tawa")
  })
  it("differs when any filter differs", () => {
    expect(myOrdersSignature({ period: "3m", status: "all", q: "" })).not.toBe(myOrdersSignature({ period: "3m", status: "all", q: "x" }))
  })
})
