import { z } from "zod"
import { firstParam, LIMITS } from "@/lib/validation"

/** Rows per page on the admin Products list (server page 1, then `loadMoreAdminProducts`). */
export const ADMIN_PRODUCTS_PAGE_SIZE = 24

export const PRODUCT_STOCK_FILTERS = ["all", "active", "hidden", "featured", "low-stock", "sold-out"] as const
export type ProductStockFilter = (typeof PRODUCT_STOCK_FILTERS)[number]

export type AdminProductCounts = Record<ProductStockFilter, number>

/** `category` is a category id (uuid). */
export type AdminProductFilters = { filter: ProductStockFilter; category: string | null; q: string }

export const DEFAULT_ADMIN_PRODUCT_FILTERS: AdminProductFilters = { filter: "all", category: null, q: "" }

const isStockFilter = (v: string | undefined): v is ProductStockFilter => (PRODUCT_STOCK_FILTERS as readonly string[]).includes(v ?? "")

/** Letters, digits, spaces and hyphens only: nothing that has meaning in a PostgREST filter can get through. */
export function sanitizeProductSearch(raw: string): string {
  return raw.replace(/[^\p{L}\p{M}0-9\s-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, LIMITS.productSearch.max)
}

export function normalizeAdminProductFilters(input: { filter?: string; category?: string | null; q?: string }): AdminProductFilters {
  return {
    filter: isStockFilter(input.filter) ? input.filter : "all",
    category: input.category && z.uuid().safeParse(input.category).success ? input.category : null,
    q: sanitizeProductSearch(input.q ?? ""),
  }
}

export function parseAdminProductFilters(sp: Record<string, string | string[] | undefined>): AdminProductFilters {
  return normalizeAdminProductFilters({ filter: firstParam(sp.filter), category: firstParam(sp.category), q: firstParam(sp.q) })
}

export const productFiltersSignature = (f: AdminProductFilters): string => `${f.filter}|${f.category ?? ""}|${f.q}`

export function productFiltersToSearchParams(f: AdminProductFilters): URLSearchParams {
  const sp = new URLSearchParams()
  if (f.filter !== "all") sp.set("filter", f.filter)
  if (f.category) sp.set("category", f.category)
  if (f.q) sp.set("q", f.q)
  return sp
}
