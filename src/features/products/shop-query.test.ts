import { describe, expect, it } from "vitest"
import { placeholderProduct } from "./placeholders"
import { DEFAULT_SHOP_FILTERS, PRODUCTS_PER_PAGE, parseShopFilters, runShopQuery, shopFiltersSignature, shopFiltersToSearchParams, type ShopFilters } from "./shop-query"
import type { Product } from "./types"

const P = (n: number, over: Partial<Product> = {}): Product => ({
  ...placeholderProduct(n),
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  slug: `p-${n}`,
  name: `Item ${n}`,
  price: 100 + n,
  createdAt: `2026-01-${String(10 + (n % 15)).padStart(2, "0")}T00:00:00.000Z`,
  ...over,
})
const F = (over: Partial<ShopFilters> = {}): ShopFilters => ({ ...DEFAULT_SHOP_FILTERS, ...over })
const many = (n: number) => Array.from({ length: n }, (_, i) => P(i + 1))

describe("parseShopFilters", () => {
  it("defaults", () => expect(parseShopFilters({})).toEqual(DEFAULT_SHOP_FILTERS))
  it("clamps and cleans hostile input", () => {
    const f = parseShopFilters({ page: "0", sort: "evil", q: "x".repeat(500), category: ["a", "b"] })
    expect(f.page).toBe(1)
    expect(f.sort).toBe("featured")
    expect(f.q.length).toBeLessThanOrEqual(80)
    expect(f.category).toBe("a")
    expect(parseShopFilters({ page: "abc" }).page).toBe(1)
    expect(parseShopFilters({ page: "3" }).page).toBe(3)
  })
  it("lowercases the category slug so ?category=Candles matches", () => {
    expect(parseShopFilters({ category: "Candles" }).category).toBe("candles")
  })
  it("round-trips through the URL without defaults", () => {
    expect(shopFiltersToSearchParams(DEFAULT_SHOP_FILTERS).toString()).toBe("")
    const f = F({ q: "candle", category: "gifts", sort: "price-asc", page: 2 })
    expect(parseShopFilters(Object.fromEntries(shopFiltersToSearchParams(f)))).toEqual(f)
    expect(shopFiltersSignature(f)).not.toBe(shopFiltersSignature(DEFAULT_SHOP_FILTERS))
  })
})

describe("runShopQuery", () => {
  it("filters by category slug", () => {
    const ps = [P(1, { category: { name: "A", slug: "a" } }), P(2, { category: { name: "B", slug: "b" } })]
    expect(runShopQuery(ps, F({ category: "b" })).cards.map((c) => c.id)).toEqual([ps[1].id])
  })
  it("sorts in-stock before sold-out in every sort, then by the sort key", () => {
    const ps = [P(1, { price: 500 }), P(2, { price: 100, stock: 0 }), P(3, { price: 300 })]
    const ids = (sort: ShopFilters["sort"]) => runShopQuery(ps, F({ sort })).cards.map((c) => c.slug)
    expect(ids("price-asc")).toEqual(["p-3", "p-1", "p-2"])
    expect(ids("price-desc")).toEqual(["p-1", "p-3", "p-2"])
    expect(runShopQuery(ps, F({ sort: "new" })).cards.at(-1)?.slug).toBe("p-2")
  })
  it("applies price phrases in the search", () => {
    const ps = [P(1, { name: "Candle small", price: 300 }), P(2, { name: "Candle big", price: 900 })]
    expect(runShopQuery(ps, F({ q: "candle under 500" })).cards.map((c) => c.slug)).toEqual(["p-1"])
  })
  it("pages 12 at a time and reports totals", () => {
    const r = runShopQuery(many(30), F({ page: 2 }))
    expect(r.total).toBe(30)
    expect(r.totalPages).toBe(3)
    expect(r.cards).toHaveLength(PRODUCTS_PER_PAGE)
    expect(runShopQuery(many(30), F({ page: 3 })).cards).toHaveLength(6)
  })
  it("clamps a page past the end to the last page", () => {
    const r = runShopQuery(many(30), F({ page: 99 }))
    expect(r.page).toBe(3)
    expect(r.cards).toHaveLength(6)
  })
  it("falls back to popular in-stock picks when nothing matches", () => {
    const ps = [P(1, { stock: 0 }), ...many(20).slice(1)]
    const r = runShopQuery(ps, F({ q: "zzzzqqxx" }))
    expect(r.fallback).toBe(true)
    expect(r.cards).toHaveLength(PRODUCTS_PER_PAGE)
    expect(r.cards.every((c) => c.stock > 0)).toBe(true)
    expect(runShopQuery(ps, F()).fallback).toBe(false)
  })
  it("sends slim cards: one photo, no search or description fields", () => {
    const c = runShopQuery(many(3), F()).cards[0] as unknown as Record<string, unknown>
    expect((c.images as string[]).length).toBeLessThanOrEqual(1)
    for (const k of ["searchText", "description", "specs", "seoTitle", "highlights"]) expect(c).not.toHaveProperty(k)
  })
})
