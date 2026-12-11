import { PageHeader } from "@/components/store/page-header"
import type { ShopFilters, ShopPageResult } from "@/features/products/shop-query"
import type { Category } from "@/features/products/types"
import { ShopBrowser } from "./shop-browser"
import styles from "./page-views.module.css"

/** A category page body (no JSON-LD). The page passes real data; loading.tsx passes placeholders inside <Skeletonize>. */
export function CategoryView({
  category,
  slug,
  filters,
  result,
  preview = false,
}: {
  category: Pick<Category, "name" | "description">
  slug: string
  filters: ShopFilters
  result: ShopPageResult
  preview?: boolean
}) {
  return (
    <>
      <PageHeader
        title={category.name}
        description={category.description}
        breadcrumbs={[{ name: "Home", href: "/" }, { name: "Shop all", href: "/products" }, { name: category.name }]}
      />
      <div className={styles.pageBodyContainer}>
        {/* the shop query falls back to popular picks when nothing matches: for a category that means it has no products */}
        {result.fallback ? (
          <p className={styles.emptyCollectionBox}>New products for this category are coming soon. Check back shortly!</p>
        ) : (
          <ShopBrowser basePath={`/category/${slug}`} categories={null} filters={filters} result={result} preview={preview} />
        )}
      </div>
    </>
  )
}
