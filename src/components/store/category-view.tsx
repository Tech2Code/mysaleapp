import { Suspense } from "react"
import { Skeletonize } from "@/components/shared/skeletonize"
import { PageHeader } from "@/components/store/page-header"
import { PagedProductGrid } from "@/components/store/paged-product-grid"
import { placeholderCards } from "@/features/products/placeholders"
import { toCardData, type Category, type ProductCardData } from "@/features/products/types"
import { ProductGrid } from "./product-grid"
import styles from "./page-views.module.css"

/** A category page body (no JSON-LD). The page passes real data; loading.tsx passes placeholders inside <Skeletonize>. */
export function CategoryView({ category, products }: { category: Pick<Category, "name" | "description">; products: ProductCardData[] }) {
  return (
    <>
      <PageHeader
        title={category.name}
        description={category.description}
        breadcrumbs={[{ name: "Home", href: "/" }, { name: "Shop all", href: "/products" }, { name: category.name }]}
      />
      <div className={styles.pageBodyContainer}>
        {products.length ? (
          // PagedProductGrid reads ?page= (useSearchParams), which must sit inside a Suspense boundary
          <Suspense
            fallback={
              <Skeletonize>
                <ProductGrid products={placeholderCards(12)} />
              </Skeletonize>
            }
          >
            <PagedProductGrid products={products.map(toCardData)} />
          </Suspense>
        ) : (
          <p className={styles.emptyCollectionBox}>
            New products for this category are coming soon. Check back shortly!
          </p>
        )}
      </div>
    </>
  )
}
