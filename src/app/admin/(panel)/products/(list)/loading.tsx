import { ProductsView } from "@/components/admin/products-view"
import { Skeletonize } from "@/components/shared/skeletonize"
import { DEFAULT_ADMIN_PRODUCT_FILTERS } from "@/features/products/admin-filters"
import { placeholderAdminProductCounts, placeholderAdminProducts } from "@/features/products/placeholders"

export default function Loading() {
  return (
    <Skeletonize>
      <ProductsView products={placeholderAdminProducts(12)} total={12} counts={placeholderAdminProductCounts()} categories={[]} filters={DEFAULT_ADMIN_PRODUCT_FILTERS} />
    </Skeletonize>
  )
}
