import "server-only"
import { z } from "zod"
import { requireAdmin } from "@/features/auth/guards"
import { getServerSupabase } from "@/lib/supabase/server"
import { searchTokens, tokenOrFilter } from "@/lib/search-tokens"
import { ADMIN_PRODUCTS_PAGE_SIZE, PRODUCT_STOCK_FILTERS, type AdminProductCounts, type AdminProductFilters, type ProductStockFilter } from "./admin-filters"
import {
  ADMIN_PRODUCT_SELECT,
  mapAdminProduct,
  mapCategory,
  mapProduct,
  PRODUCT_SELECT,
  type AdminProductDbRow,
  type AdminProductRow,
  type Category,
  type CategoryRow,
  type Product,
  type ProductRow,
  type StockAlert,
} from "./types"

/** The few builder methods the chip needs; each returns the same kind of builder. */
interface ChipBuilder {
  eq(column: string, value: string | boolean | number): ChipBuilder
  gt(column: string, value: number): ChipBuilder
  lte(column: string, value: number): ChipBuilder
  or(filters: string): ChipBuilder
}

/** Applies the stock/visibility chip, the category and the search words to a `products` query (shared by the list and the chip counts, so the numbers always match the rows). */
function applyChip<Q>(query: Q, filter: ProductStockFilter, category: string | null, search: string): Q {
  // Cast: constraining Q to the PostgREST builder types makes TS give up ("excessively deep").
  let q = query as unknown as ChipBuilder
  if (category) q = q.eq("category_id", category)
  if (filter === "active") q = q.eq("is_active", true)
  else if (filter === "hidden") q = q.eq("is_active", false)
  else if (filter === "featured") q = q.eq("is_featured", true)
  else if (filter === "low-stock") q = q.gt("stock", 0).lte("stock", 5)
  else if (filter === "sold-out") q = q.eq("stock", 0)
  // every word must match name or slug, in any order (same rule as the global admin search)
  for (const token of searchTokens(search)) q = q.or(tokenOrFilter(token, ["name", "slug"]))
  return q as unknown as Q
}

/**
 * One page of the admin Products list: uncached, includes hidden products (RLS allows admins), filtered and
 * searched in the database so a big catalogue never loads at once. Page 1 is rendered by the server page; the
 * following pages come from `loadMoreAdminProducts`.
 */
export async function listAdminProducts(
  filters: AdminProductFilters,
  page: number
): Promise<{ products: AdminProductRow[]; total: number; page: number }> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const safePage = Math.max(1, Math.trunc(page) || 1)
  const from = (safePage - 1) * ADMIN_PRODUCTS_PAGE_SIZE

  const run = async () => {
    return applyChip(supabase.from("products").select(ADMIN_PRODUCT_SELECT, { count: "exact" }), filters.filter, filters.category, filters.q)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }) // tiebreak: stable pages while scrolling
      .range(from, from + ADMIN_PRODUCTS_PAGE_SIZE - 1)
      .returns<AdminProductDbRow[]>()
  }
  const [, { data, error, count }] = await Promise.all([adminCheck, run()])
  // PGRST103: the page is past the last one (the list shrank while scrolling) -> an empty page, the client stops
  if (error?.code === "PGRST103" && safePage > 1) return { products: [], total: 0, page: safePage }
  if (error) throw new Error(error.message)
  return { products: (data ?? []).map(mapAdminProduct), total: count ?? 0, page: safePage }
}

/** Numbers on the filter chips, narrowed by the chosen category and the search words. Six cheap head-only count queries, no rows. */
export async function getAdminProductCounts(category: string | null, search = ""): Promise<AdminProductCounts> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const results = await Promise.all([
    adminCheck,
    ...PRODUCT_STOCK_FILTERS.map((chip) => applyChip(supabase.from("products").select("id", { count: "exact", head: true }), chip, category, search)),
  ])
  const counts = {} as AdminProductCounts
  PRODUCT_STOCK_FILTERS.forEach((chip, i) => {
    const res = results[i + 1] as { count: number | null; error: { message: string } | null }
    if (res.error) throw new Error(res.error.message)
    counts[chip] = res.count ?? 0
  })
  return counts
}

/** Id + name of every category, for the Products category filter. */
export async function listProductCategoryOptions(): Promise<{ id: string; name: string }[]> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase.from("categories").select("id, name").order("sort").returns<{ id: string; name: string }[]>(),
  ])
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function getProductForEdit(idOrSlug: string): Promise<Product | null> {
  const adminCheck = requireAdmin()
  const key = decodeURIComponent(idOrSlug).trim()
  if (!key) {
    await adminCheck
    return null
  }
  const isUuid = z.uuid().safeParse(key).success
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq(isUuid ? "id" : "slug", key)
      .maybeSingle<ProductRow>(),
  ])
  if (error) throw new Error(error.message)
  return data ? mapProduct(data) : null
}

export async function listAllCategories(): Promise<(Category & { productCount: number })[]> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase
      .from("categories")
      .select("*, products(count)")
      .order("sort")
      .limit(200)
      .returns<(CategoryRow & { products: { count: number }[] })[]>(),
  ])
  if (error) throw new Error(error.message)
  return data.map((row) => ({ ...mapCategory(row), productCount: row.products[0]?.count ?? 0 }))
}

type StockAlertRow = {
  id: string
  product_id: string
  variant_id?: string | null
  variant_label?: string | null
  customer_name: string
  phone: string
  status: "waiting" | "notified"
  notified_at: string | null
  created_at: string
  product: {
    name: string
    slug: string
    stock: number
    images: string[] | null
    variants?: Array<{ id?: string; label?: string; stock?: number }> | null
  } | null
}

/** Back-in-stock customer alert list for Admin. Returns [] gracefully if migration 0068 is not yet applied. */
export async function listStockAlerts(): Promise<StockAlert[]> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase
      .from("stock_alerts")
      .select("id, product_id, variant_id, variant_label, customer_name, phone, status, notified_at, created_at, product:products(name, slug, stock, images, variants)")
      .order("status", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<StockAlertRow[]>(),
  ])
  if (error || !data) return []
  return data
    .filter((r) => Boolean(r.product))
    .map((r) => {
      const variants = Array.isArray(r.product?.variants) ? r.product.variants : []
      const matchedVariant = r.variant_id ? variants.find((v) => v?.id === r.variant_id) : undefined
      const resolvedStock = r.variant_id
        ? Number(matchedVariant?.stock ?? 0)
        : Number(r.product?.stock ?? 0)
      const resolvedLabel = matchedVariant?.label?.trim() || r.variant_label?.trim() || null
      return {
        id: r.id,
        productId: r.product_id,
        variantId: r.variant_id ?? null,
        variantLabel: resolvedLabel,
        productName: r.product?.name ?? "Product",
        productSlug: r.product?.slug ?? "",
        productImage: r.product?.images?.[0] ?? null,
        productStock: resolvedStock,
        customerName: r.customer_name ?? "",
        phone: r.phone,
        status: r.status === "notified" ? "notified" : "waiting",
        notifiedAt: r.notified_at ?? null,
        createdAt: r.created_at,
      }
    })
}

export type PriceHistoryEntry = {
  id: number
  price: number
  compareAtPrice: number | null
  variants: { label: string; price: number }[]
  changedAt: string
}

/** Newest first, capped; written by the `products_price_history` trigger (migration 0107). */
export async function getProductPriceHistory(productId: string, limit = 50): Promise<{ entries: PriceHistoryEntry[]; now: number }> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase
      .from("product_price_history")
      .select("id, price, compare_at_price, variant_prices, changed_at")
      .eq("product_id", productId)
      .order("changed_at", { ascending: false })
      .limit(limit),
  ])
  // Table missing (migration not applied yet) must not break the edit page.
  if (error || !data) return { entries: [], now: Date.now() }
  const entries = data.map((r) => ({
    id: r.id as number,
    price: Number(r.price),
    compareAtPrice: r.compare_at_price == null ? null : Number(r.compare_at_price),
    variants: Array.isArray(r.variant_prices)
      ? (r.variant_prices as { label?: unknown; price?: unknown }[]).map((v) => ({ label: String(v.label ?? ""), price: Number(v.price) }))
      : [],
    changedAt: String(r.changed_at),
  }))
  return { entries, now: Date.now() }
}
