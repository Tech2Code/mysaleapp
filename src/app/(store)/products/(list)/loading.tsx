import { Skeletonize } from "@/components/shared/skeletonize"
import { ProductsPageView } from "@/components/store/page-views"
import { placeholderCategories, placeholderShopResult } from "@/features/products/placeholders"
import { DEFAULT_SHOP_FILTERS } from "@/features/products/shop-query"

export default function Loading() {
  return (
    <Skeletonize>
      <ProductsPageView filters={DEFAULT_SHOP_FILTERS} result={placeholderShopResult()} categories={placeholderCategories(5)} preview />
    </Skeletonize>
  )
}
