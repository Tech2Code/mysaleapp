import { describe, expect, it } from "vitest"
import { DEFAULT_SHOP_FILTERS, type ShopFilters } from "./shop-query"
import { shopMetadataParts } from "./shop-seo"

const F = (over: Partial<ShopFilters> = {}): ShopFilters => ({ ...DEFAULT_SHOP_FILTERS, ...over })

describe("shopMetadataParts", () => {
  it("the first page is indexable, canonical is the bare path and points to page 2", () => {
    expect(shopMetadataParts("/products", F(), 1, 5)).toEqual({ canonicalPath: "/products", noindex: false, prevPath: null, nextPath: "/products?page=2" })
  })
  it("a middle page is its own canonical; page 2's previous is the bare path", () => {
    expect(shopMetadataParts("/products", F({ page: 2 }), 2, 5)).toMatchObject({ canonicalPath: "/products?page=2", prevPath: "/products", nextPath: "/products?page=3" })
    expect(shopMetadataParts("/products", F({ page: 3 }), 3, 5)).toMatchObject({ prevPath: "/products?page=2" })
  })
  it("the last page has no next", () => {
    expect(shopMetadataParts("/products", F({ page: 5 }), 5, 5).nextPath).toBeNull()
  })
  it("a clamped page (?page=99) is described by the page actually served", () => {
    expect(shopMetadataParts("/products", F({ page: 99 }), 5, 5)).toMatchObject({ canonicalPath: "/products?page=5", nextPath: null })
  })
  it("searches and non-default sorts are noindex and canonicalise to the plain list", () => {
    expect(shopMetadataParts("/products", F({ q: "candle" }), 1, 1)).toMatchObject({ noindex: true, canonicalPath: "/products", prevPath: null, nextPath: null })
    expect(shopMetadataParts("/products", F({ sort: "price-asc", page: 2 }), 2, 5)).toMatchObject({ noindex: true, canonicalPath: "/products" })
  })
  it("/products?category=x canonicalises to the category page (no duplicate content)", () => {
    expect(shopMetadataParts("/products", F({ category: "gifts", page: 2 }), 2, 3)).toMatchObject({ noindex: false, canonicalPath: "/category/gifts?page=2" })
  })
  it("a list with nothing to show (unknown or empty category) is noindex and not canonical to a category path", () => {
    expect(shopMetadataParts("/products", F({ category: "nope" }), 1, 1, true)).toMatchObject({ noindex: true, canonicalPath: "/products" })
    expect(shopMetadataParts("/category/nope", F({ category: "nope" }), 1, 1, true)).toMatchObject({ noindex: true, canonicalPath: "/category/nope" })
  })
  it("a category page keeps its own path", () => {
    expect(shopMetadataParts("/category/gifts", F({ category: "gifts" }), 1, 2)).toMatchObject({ canonicalPath: "/category/gifts", nextPath: "/category/gifts?page=2" })
  })
})
