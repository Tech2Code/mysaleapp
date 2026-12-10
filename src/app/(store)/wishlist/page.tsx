import type { Metadata } from "next"
import { WishlistPageView } from "@/components/store/page-views"

export const metadata: Metadata = { title: "Wishlist", robots: { index: false } }

export default function WishlistPage() {
  // the saved products are fetched in the browser by id (no catalogue in the page)
  return <WishlistPageView />
}
