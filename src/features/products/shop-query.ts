import { LIMITS } from "@/lib/validation"
import {
  buildSearchText,
  parseSearchQuery,
  priceDistanceToQuery,
  scoreProductSearch,
  toCardData,
  type Product,
  type ProductCardData,
} from "./types"

export const PRODUCTS_PER_PAGE = 12
/** Highest page the shop serves (a guard against absurd `?page=` values; 500 pages x 12 = 6000 products). */
export const SHOP_MAX_PAGE = 500

export const SHOP_SORTS = {
  featured: "Featured",
  new: "Newest",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
} as const
export type ShopSort = keyof typeof SHOP_SORTS

export type ShopFilters = { q: string; category: string; sort: ShopSort; page: number }
export const DEFAULT_SHOP_FILTERS: ShopFilters = { q: "", category: "all", sort: "featured", page: 1 }

export type ShopPageResult = {
  cards: ProductCardData[]
  total: number
  totalPages: number
  /** The page actually served (a `?page=` past the end is clamped to the last page). */
  page: number
  /** Nothing matched: `cards` are popular in-stock picks instead. */
  fallback: boolean
}

type RawParams = Record<string, string | string[] | undefined>
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""))
const isSort = (v: string): v is ShopSort => v in SHOP_SORTS
const SLUG = /^[a-z0-9-]{1,80}$/i

/** Reads the shop URL (`?q=&category=&sort=&page=`) into clean filters: anything odd falls back to the default. */
export function parseShopFilters(raw: RawParams): ShopFilters {
  const sort = first(raw.sort)
  const category = first(raw.category)
  const page = Number.parseInt(first(raw.page), 10)
  return {
    q: first(raw.q).trim().slice(0, LIMITS.search.max),
    category: SLUG.test(category) ? category.toLowerCase() : "all",
    sort: isSort(sort) ? sort : "featured",
    page: Number.isFinite(page) && page > 1 ? Math.min(page, SHOP_MAX_PAGE) : 1,
  }
}

/** The URL query for these filters, defaults left out. */
export function shopFiltersToSearchParams(f: ShopFilters): URLSearchParams {
  const sp = new URLSearchParams()
  if (f.q) sp.set("q", f.q)
  if (f.category !== "all") sp.set("category", f.category)
  if (f.sort !== "featured") sp.set("sort", f.sort)
  if (f.page > 1) sp.set("page", String(f.page))
  return sp
}

/** Changes whenever the server sends back different results (for `useFilterNavigation`). */
export const shopFiltersSignature = (f: ShopFilters): string => JSON.stringify([f.q, f.category, f.sort, f.page])

const inStockFirst = (a: Product, b: Product) => Number(b.stock > 0) - Number(a.stock > 0)

/** Search + category + sort + paging over the (cached) active catalogue. Pure: the scoring is shared with the header search. */
export function runShopQuery(products: Product[], f: ShopFilters): ShopPageResult {
  const q = f.q.trim()
  const parsed = q ? parseSearchQuery(q) : null
  const scored: { p: Product; score: number }[] = []
  for (const p of products) {
    if (f.category !== "all" && p.category?.slug !== f.category) continue
    if (!parsed) {
      scored.push({ p, score: Number(p.isFeatured) })
      continue
    }
    const score = scoreProductSearch({ name: p.name, price: p.price, category: p.category, isFeatured: p.isFeatured, searchText: buildSearchText(p) }, parsed)
    if (score !== null) scored.push({ p, score })
  }

  if (scored.length === 0 && products.length > 0) {
    const relaxed = parsed ? { ...parsed, minPrice: null, maxPrice: null } : null
    const text = new Map<string, string>()
    const score = (p: Product) => {
      if (!relaxed) return 0
      if (!text.has(p.id)) text.set(p.id, buildSearchText(p))
      return scoreProductSearch({ name: p.name, price: p.price, category: p.category, isFeatured: p.isFeatured, searchText: text.get(p.id)! }, relaxed) ?? 0
    }
    const picks = products
      .toSorted((a, b) => {
        const stock = inStockFirst(a, b)
        if (stock !== 0) return stock
        if (parsed) {
          const s = score(b) - score(a)
          if (s !== 0) return s
          const d = priceDistanceToQuery(a.price, parsed) - priceDistanceToQuery(b.price, parsed)
          if (d !== 0) return d
        }
        return Number(b.isFeatured) - Number(a.isFeatured)
      })
      .slice(0, PRODUCTS_PER_PAGE)
    return { cards: picks.map(slim), total: 0, totalPages: 1, page: 1, fallback: true }
  }

  const byStock = (a: { p: Product }, b: { p: Product }) => inStockFirst(a.p, b.p)
  switch (f.sort) {
    case "new":
      scored.sort((a, b) => byStock(a, b) || b.p.createdAt.localeCompare(a.p.createdAt))
      break
    case "price-asc":
      scored.sort((a, b) => byStock(a, b) || a.p.price - b.p.price)
      break
    case "price-desc":
      scored.sort((a, b) => byStock(a, b) || b.p.price - a.p.price)
      break
    default:
      scored.sort((a, b) => byStock(a, b) || b.score - a.score || Number(b.p.isFeatured) - Number(a.p.isFeatured))
  }

  const totalPages = Math.max(1, Math.ceil(scored.length / PRODUCTS_PER_PAGE))
  const page = Math.min(Math.max(1, f.page), totalPages)
  const cards = scored.slice((page - 1) * PRODUCTS_PER_PAGE, page * PRODUCTS_PER_PAGE).map((x) => slim(x.p))
  return { cards, total: scored.length, totalPages, page, fallback: false }
}

/** Card fields only, first photo only: what is serialized to the browser. */
function slim(p: Product): ProductCardData {
  return { ...toCardData(p), images: p.images.slice(0, 1) }
}
