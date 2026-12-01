import { ProductFormView } from "@/components/admin/page-views"
import { Skeletonize } from "@/components/shared/skeletonize"
import { placeholderCategories, placeholderProduct } from "@/features/products/placeholders"

// specs: [] on purpose. This skeleton is prerendered, and react-hook-form's useFieldArray gives every row a
// crypto.randomUUID() id, which Cache Components rejects at build time ("unstable value in a Client Component").
const skeletonProduct = () => ({ ...placeholderProduct(), specs: [] })

export default function Loading() {
  return (
    <Skeletonize>
      <ProductFormView product={skeletonProduct()} categories={placeholderCategories(3)} />
    </Skeletonize>
  )
}
