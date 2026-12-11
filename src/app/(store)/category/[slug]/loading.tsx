import { Skeletonize } from "@/components/shared/skeletonize"
import { CategoryView } from "@/components/store/category-view"
import { placeholderCategory, placeholderShopResult } from "@/features/products/placeholders"
import { DEFAULT_SHOP_FILTERS } from "@/features/products/shop-query"

export default function Loading() {
  return (
    <Skeletonize>
      <CategoryView category={placeholderCategory()} slug="all" filters={DEFAULT_SHOP_FILTERS} result={placeholderShopResult()} preview />
    </Skeletonize>
  )
}
