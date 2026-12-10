import { describe, expect, it } from "vitest"
import { LIMITS } from "@/lib/validation"
import { loadMoreAdminProductsSchema } from "./schema"
import {
  parseAdminProductFilters,
  productFiltersSignature,
  productFiltersToSearchParams,
  sanitizeProductSearch,
} from "./admin-filters"

const UUID = "3f2b8c1e-9d4a-4e6b-8a1c-2b7d5e9f0a13"

describe("parseAdminProductFilters", () => {
  it("defaults", () => {
    expect(parseAdminProductFilters({})).toEqual({ filter: "all", category: null, q: "" })
  })
  it("rejects unknown filter and bad category, keeps valid ones", () => {
    expect(parseAdminProductFilters({ filter: "hack", category: "nope" })).toEqual({ filter: "all", category: null, q: "" })
    expect(parseAdminProductFilters({ filter: "sold-out", category: UUID, q: "diya" })).toEqual({ filter: "sold-out", category: UUID, q: "diya" })
  })
  it("uses the first value of an array param", () => {
    expect(parseAdminProductFilters({ filter: ["featured", "hidden"] }).filter).toBe("featured")
  })
})

describe("sanitizeProductSearch", () => {
  it("strips PostgREST-significant characters and collapses spaces", () => {
    const out = sanitizeProductSearch('red, saree (%"x\\)')
    expect(out).not.toMatch(/[,()%"\\]/)
    expect(out).not.toMatch(/\s{2,}/)
    expect(out).toBe("red saree x")
  })
  it("symbols only becomes empty", () => {
    expect(sanitizeProductSearch("%%%")).toBe("")
  })
  it("keeps hyphens and non-latin letters", () => {
    expect(sanitizeProductSearch("clay-diya दीया")).toBe("clay-diya दीया")
  })
  it("caps the length", () => {
    expect(sanitizeProductSearch("a".repeat(200)).length).toBe(LIMITS.productSearch.max)
  })
})

describe("url + signature", () => {
  it("omits defaults", () => {
    expect(productFiltersToSearchParams({ filter: "all", category: null, q: "" }).size).toBe(0)
  })
  it("serialises set filters", () => {
    expect(productFiltersToSearchParams({ filter: "sold-out", category: null, q: "diya" }).toString()).toBe("filter=sold-out&q=diya")
  })
  it("signature changes with every field", () => {
    const base = { filter: "all", category: null, q: "" } as const
    const sigs = new Set([
      productFiltersSignature(base),
      productFiltersSignature({ ...base, filter: "active" }),
      productFiltersSignature({ ...base, category: UUID }),
      productFiltersSignature({ ...base, q: "x" }),
    ])
    expect(sigs.size).toBe(4)
    expect(productFiltersSignature(base)).toBe(productFiltersSignature({ ...base }))
  })
})

describe("loadMoreAdminProductsSchema", () => {
  const ok = { filter: "active", category: null, q: "diya", page: 2 }
  it("accepts a valid request", () => {
    expect(loadMoreAdminProductsSchema.safeParse(ok).success).toBe(true)
  })
  it.each([
    ["page 1 (page 1 is rendered by the server)", { ...ok, page: 1 }],
    ["page past the cap", { ...ok, page: 1001 }],
    ["fractional page", { ...ok, page: 2.5 }],
    ["unknown filter", { ...ok, filter: "nope" }],
    ["non-uuid category", { ...ok, category: "x" }],
    ["too-long search", { ...ok, q: "a".repeat(LIMITS.productSearch.max + 1) }],
  ])("rejects %s", (_name, input) => {
    expect(loadMoreAdminProductsSchema.safeParse(input).success).toBe(false)
  })
})
