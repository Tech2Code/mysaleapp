import type { Metadata } from "next"
import { CartPageView } from "@/components/store/page-views"
import { getActiveProducts } from "@/features/products/queries"
import { toLiveProduct } from "@/features/products/types"

export const metadata: Metadata = { title: "Your cart", robots: { index: false } }

export default async function CartPage() {
  // The cart itself is checked in the browser by id; the page only picks a few products for the empty-cart state.
  const picks = (await getActiveProducts()).filter((p) => p.stock > 0).slice(0, 4).map(toLiveProduct)

  return <CartPageView picks={picks} />
}
