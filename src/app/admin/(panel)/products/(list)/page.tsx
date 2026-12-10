import type { Metadata } from "next"
import { ProductsView } from "@/components/admin/products-view"
import { parseAdminProductFilters } from "@/features/products/admin-filters"
import { getAdminProductCounts, listAdminProducts, listProductCategoryOptions, listStockAlerts } from "@/features/products/admin-queries"
import { getStoreSettings } from "@/features/settings/queries"

export const metadata: Metadata = { title: "Products" }

export default async function AdminProductsPage({ searchParams }: PageProps<"/admin/products">) {
  const filters = parseAdminProductFilters(await searchParams)
  // Page 1 only: the list loads the following pages as the admin scrolls (loadMoreAdminProducts).
  const [{ products, total }, counts, categories, stockAlerts, settings] = await Promise.all([
    listAdminProducts(filters, 1),
    getAdminProductCounts(filters.category, filters.q),
    listProductCategoryOptions(),
    listStockAlerts(),
    getStoreSettings(),
  ])
  return <ProductsView products={products} total={total} counts={counts} categories={categories} filters={filters} stockAlerts={stockAlerts} shopName={settings.shopName} />
}
