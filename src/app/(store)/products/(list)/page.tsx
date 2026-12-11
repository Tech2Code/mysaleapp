import type { Metadata } from "next"
import { Suspense } from "react"
import { JsonLd } from "@/components/shared/json-ld"
import { Skeletonize } from "@/components/shared/skeletonize"
import { ProductsPageView } from "@/components/store/page-views"
import { placeholderCategories, placeholderShopResult } from "@/features/products/placeholders"
import { getCategoriesWithCounts, getShopPage } from "@/features/products/queries"
import { DEFAULT_SHOP_FILTERS, parseShopFilters } from "@/features/products/shop-query"
import { shopMetadataParts } from "@/features/products/shop-seo"
import { getStoreSettings } from "@/features/settings/queries"
import { absoluteUrl, breadcrumbJsonLd, itemListJsonLd, pageMetadata } from "@/lib/seo"

export async function generateMetadata({ searchParams }: PageProps<"/products">): Promise<Metadata> {
  const filters = parseShopFilters(await searchParams)
  const shop = await getStoreSettings()
  // a search / custom sort never needs the page count (it is noindex)
  const result = filters.q || filters.sort !== DEFAULT_SHOP_FILTERS.sort ? null : await getShopPage(filters)
  const seo = shopMetadataParts("/products", filters, result?.page ?? 1, result?.totalPages ?? 1, result?.fallback ?? false)
  const meta = pageMetadata(shop, {
    title: "Shop all products",
    description: `Browse every product at ${shop.shopName}. ${shop.tagline}. Pay securely online.`,
    path: seo.canonicalPath,
  })
  return {
    ...meta,
    ...(seo.noindex ? { robots: { index: false, follow: true } } : {}), // let crawlers follow the product links, just don't index the variation
    pagination: { previous: seo.prevPath && absoluteUrl(seo.prevPath), next: seo.nextPath && absoluteUrl(seo.nextPath) },
  }
}

// Reading `searchParams` inside <Suspense> keeps navigation instant: the shell streams first, then the page of results.
export default function ProductsPage({ searchParams }: PageProps<"/products">) {
  return (
    <Suspense
      fallback={
        <Skeletonize>
          <ProductsPageView filters={DEFAULT_SHOP_FILTERS} result={placeholderShopResult()} categories={placeholderCategories(5)} preview />
        </Skeletonize>
      }
    >
      <ProductsContent searchParams={searchParams} />
    </Suspense>
  )
}

async function ProductsContent({ searchParams }: Pick<PageProps<"/products">, "searchParams">) {
  const filters = parseShopFilters(await searchParams)
  const [result, categories] = await Promise.all([getShopPage(filters), getCategoriesWithCounts()])

  return (
    <>
      <ProductsPageView filters={filters} result={result} categories={categories} />
      <JsonLd
        data={[
          itemListJsonLd(result.fallback ? [] : result.cards, await getStoreSettings()),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Shop all", path: "/products" },
          ]),
        ]}
      />
    </>
  )
}
