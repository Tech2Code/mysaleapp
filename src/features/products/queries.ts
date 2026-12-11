import "server-only"
import { cacheLife, cacheTag } from "next/cache"
import { fetchAllPages } from "@/lib/paginate-all"
import { PRODUCTS_PER_PAGE, runShopQuery, type ShopFilters, type ShopPageResult, type ShopSort } from "./shop-query"
import { getPublicSupabase } from "@/lib/supabase/public"
import { demoCategories, demoProducts } from "./demo-data"
import {
  mapCategory,
  mapProduct,
  PRODUCT_SELECT,
  type Category,
  type CategoryRow,
  type Product,
  type ProductReview,
  type ProductRow,
} from "./types"

/** Cache tags — admin mutations call updateTag() with these. */
export const CACHE_TAGS = {
  products: "products",
  categories: "categories",
} as const

/**
 * Public catalogue reads. The catalogue is a few hundred items (588 live), so we cache the
 * whole active list once and derive everything else from it in memory.
 * The cache is refreshed instantly whenever an admin saves a product.
 */
export async function getActiveProducts(): Promise<Product[]> {
  "use cache"
  // Instant updates come from updateTag(CACHE_TAGS.products) on orders, cancellations, returns and admin saves.
  // A 5-minute background revalidate also picks up pg_cron unpaid-order expiries without expiring the cache synchronously.
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products)

  const supabase = getPublicSupabase()
  if (!supabase) return demoProducts

  // Paged: one request for the whole catalogue is cut at the API's 1000-row cap and is slow/fragile at build time.
  try {
    const rows = await fetchAllPages((from, to) =>
      supabase
        .from("products")
        .select(PRODUCT_SELECT)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<ProductRow[]>()
    )
    // rows added mid-read shift the offsets: never list a product twice
    return [...new Map(rows.map((r) => [r.id, r])).values()].map(mapProduct)
  } catch (e) {
    // keep the message short: the raw error can carry a whole response body
    throw new Error(`Failed to load products: ${e instanceof Error ? e.message.slice(0, 300) : "unknown error"}`)
  }
}

export async function getCategories(): Promise<Category[]> {
  "use cache"
  cacheLife("days")
  cacheTag(CACHE_TAGS.categories)

  const supabase = getPublicSupabase()
  if (!supabase) return demoCategories

  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("sort", { ascending: true })
    .limit(200)
    .returns<CategoryRow[]>()

  if (error) throw new Error(`Failed to load categories: ${error.message}`)
  return data.map(mapCategory)
}

export async function getFeaturedProducts(limit = 8): Promise<Product[]> {
  const products = await getActiveProducts()
  const inStock = products.filter((p) => p.stock > 0)
  const featured = inStock.filter((p) => p.isFeatured)
  return (featured.length ? featured : inStock).slice(0, limit)
}

/** One product by slug: a one-row query cached per slug, so a product page never reads the whole catalogue entry. */
export async function getProductBySlug(slug: string): Promise<Product | null> {
  "use cache"
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products)

  const supabase = getPublicSupabase()
  if (!supabase) return demoProducts.find((p) => p.slug === slug) ?? null
  const { data, error } = await supabase.from("products").select(PRODUCT_SELECT).eq("slug", slug).eq("is_active", true).maybeSingle<ProductRow>()
  if (error) {
    cacheLife("seconds")
    throw new Error(`Failed to load product: ${error.message.slice(0, 300)}`)
  }
  return data ? mapProduct(data) : null
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const categories = await getCategories()
  return categories.find((c) => c.slug === slug) ?? null
}

/** In-stock products to suggest next to `product`: same category first, then the rest, newest first (8 rows at most). */
export async function getRelatedProducts(product: Product, limit = 8): Promise<Product[]> {
  return relatedProducts(product.id, product.categoryId, limit)
}

async function relatedProducts(productId: string, categoryId: string | null, limit: number): Promise<Product[]> {
  "use cache"
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products)

  const supabase = getPublicSupabase()
  if (!supabase) {
    const inStock = demoProducts.filter((p) => p.id !== productId && p.stock > 0)
    return [...inStock.filter((p) => p.categoryId === categoryId), ...inStock.filter((p) => p.categoryId !== categoryId)].slice(0, limit)
  }
  const base = () =>
    supabase.from("products").select(PRODUCT_SELECT).eq("is_active", true).gt("stock", 0).neq("id", productId)
      .order("created_at", { ascending: false }).order("id", { ascending: true }).limit(limit)
  const same = categoryId ? await base().eq("category_id", categoryId).returns<ProductRow[]>() : { data: [] as ProductRow[], error: null }
  if (same.error) {
    cacheLife("seconds")
    throw new Error(`Failed to load related products: ${same.error.message.slice(0, 300)}`)
  }
  const rows = same.data ?? []
  if (rows.length < limit) {
    let others = base().limit(limit - rows.length)
    // a product with no category counts as "another category" too (.neq alone would drop NULLs)
    if (categoryId) others = others.or(`category_id.is.null,category_id.neq.${categoryId}`)
    const rest = await others.returns<ProductRow[]>()
    if (rest.error) {
      cacheLife("seconds")
      throw new Error(`Failed to load related products: ${rest.error.message.slice(0, 300)}`)
    }
    rows.push(...(rest.data ?? []))
  }
  return rows.map(mapProduct)
}

/** Name, price and variants of the given products, for an order message (a few rows, not the whole catalogue). */
export async function getProductsByIds(ids: string[]): Promise<Pick<Product, "id" | "name" | "price" | "variants">[]> {
  const supabase = getPublicSupabase()
  if (!supabase) return demoProducts.filter((p) => ids.includes(p.id))
  const { data } = await supabase.from("products").select(PRODUCT_SELECT).in("id", ids).returns<ProductRow[]>()
  return (data ?? []).map(mapProduct)
}

/** Paid, non-cancelled orders per category over the last 30 days (migration 0097). Empty if the RPC is missing or fails. */
async function getCategoryOrderCounts(): Promise<Map<string, number>> {
  const supabase = getPublicSupabase()
  if (!supabase) return new Map()
  const { data, error } = await supabase.rpc("category_order_counts", { p_days: 30 })
  if (error || !Array.isArray(data)) return new Map()
  return new Map((data as { category_id: string; orders: number | string }[]).map((r) => [r.category_id, Number(r.orders)]))
}

/** Only categories that actually contain active products, for navigation. */
export async function getCategoriesWithCounts(): Promise<(Category & { count: number; popularity: number })[]> {
  "use cache"
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.categories)

  const [categories, products, orderCounts] = await Promise.all([getCategories(), getActiveProducts(), getCategoryOrderCounts()])
  return categories
    .map((c) => {
      const inCategory = products.filter((p) => p.categoryId === c.id)
      // No category photo? Use the cover of its first in-stock product with a photo, so cards are never blank.
      const cover =
        c.imageUrl ??
        inCategory.find((p) => p.stock > 0 && p.images[0])?.images[0] ??
        inCategory.find((p) => p.images[0])?.images[0] ??
        null
      // Popularity: verified reviews (each one is a real purchase) weighted by rating, plus featured; sold-out items don't count.
      const popularity =
        (orderCounts.get(c.id) ?? 0) * 10 +
        inCategory
          .filter((p) => p.stock > 0)
          .reduce((sum, p) => sum + (p.reviewCount ?? 0) * Math.max(p.ratingAvg ?? 0, 1) + (p.isFeatured ? 2 : 0) + 1, 0)
      return { ...c, imageUrl: cover, count: inCategory.length, popularity }
    })
    .filter((c) => c.count > 0)
}

/**
 * One page of the shop (/products, /category): search, sort and paging on the server, only the 12 cards leave it.
 * Browsing without a search is cached per (category, sort, page); a typed search is computed per request from the
 * cached catalogue and never cached per query string (unbounded keys).
 * shortcut: in-memory scoring is fine up to ~5000 products; beyond that select candidates in SQL (pg_trgm/FTS) first.
 */
export async function getShopPage(f: ShopFilters): Promise<ShopPageResult> {
  const products = await getActiveProducts()
  // Cache entries exist only for REAL (category, sort, page) combinations: the category comes from the URL and the page is clamped
  // to the real last page first, so bots cannot mint unbounded keys. Anything else is computed (cheap, in memory) and not cached.
  const inCategory = f.category === "all" ? products.length : products.filter((p) => p.category?.slug === f.category).length
  if (f.q.trim() || inCategory === 0) return runShopQuery(products, f)
  return getShopBrowse(f.category, f.sort, Math.min(f.page, Math.max(1, Math.ceil(inCategory / PRODUCTS_PER_PAGE))))
}

async function getShopBrowse(category: string, sort: ShopSort, page: number): Promise<ShopPageResult> {
  "use cache"
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products)
  return runShopQuery(await getActiveProducts(), { q: "", category, sort, page })
}

type ProductReviewRow = {
  id: string
  product_id: string
  reviewer_name: string
  rating: number
  title: string | null
  comment: string
  is_verified_purchase: boolean
  created_at: string
  updated_at: string
}

export async function getProductReviews(productId: string): Promise<ProductReview[]> {
  "use cache"
  cacheLife({ stale: 300, revalidate: 300, expire: 86400 })
  cacheTag(CACHE_TAGS.products)

  const supabase = getPublicSupabase()
  if (!supabase) return []

  const { data, error } = await supabase
    .from("product_reviews")
    .select("id, product_id, reviewer_name, rating, title, comment, is_verified_purchase, created_at, updated_at")
    .eq("product_id", productId)
    .order("updated_at", { ascending: false })
    .limit(200)
    .returns<ProductReviewRow[]>()

  if (error) {
    cacheLife("seconds")
    return []
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    productId: r.product_id,
    userId: null,
    reviewerName: r.reviewer_name,
    rating: Number(r.rating),
    title: r.title,
    comment: r.comment,
    isVerifiedPurchase: Boolean(r.is_verified_purchase),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }))
}
