import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { Skeletonize } from "@/components/shared/skeletonize"
import { CategoryView } from "@/components/store/category-view"
import { JsonLd } from "@/components/shared/json-ld"
import { placeholderCategory, placeholderShopResult } from "@/features/products/placeholders"
import { getCategories, getCategoryBySlug, getShopPage } from "@/features/products/queries"
import { DEFAULT_SHOP_FILTERS, parseShopFilters } from "@/features/products/shop-query"
import { shopMetadataParts } from "@/features/products/shop-seo"
import { getStoreSettings } from "@/features/settings/queries"
import { absoluteUrl, breadcrumbJsonLd, itemListJsonLd, pageMetadata } from "@/lib/seo"

export async function generateStaticParams() {
  const categories = await getCategories()
  // At least one param is required for build-time validation with Cache Components.
  return categories.length ? categories.map((c) => ({ slug: c.slug })) : [{ slug: "all" }]
}

export async function generateMetadata({ params, searchParams }: PageProps<"/category/[slug]">): Promise<Metadata> {
  const { slug } = await params
  const page = parseShopFilters(await searchParams).page
  const [category, shop, result] = await Promise.all([getCategoryBySlug(slug), getStoreSettings(), getShopPage({ ...DEFAULT_SHOP_FILTERS, category: slug, page })])
  if (!category) return { title: "Category not found", robots: { index: false } }
  const seo = shopMetadataParts(`/category/${category.slug}`, { ...DEFAULT_SHOP_FILTERS, category: slug, page }, result.page, result.totalPages, result.fallback)
  return {
    ...pageMetadata(shop, {
      title: category.name,
      description:
        category.description ||
        `Shop ${category.name.toLowerCase()} at ${shop.shopName}. ${shop.tagline}. Pay securely online.`,
      path: seo.canonicalPath,
    }),
    ...(seo.noindex ? { robots: { index: false, follow: true } } : {}),
    pagination: { previous: seo.prevPath && absoluteUrl(seo.prevPath), next: seo.nextPath && absoluteUrl(seo.nextPath) },
  }
}

// Reading `params` inside <Suspense> keeps navigation instant (see products/[slug]).
export default function CategoryPage({ params, searchParams }: PageProps<"/category/[slug]">) {
  return (
    <Suspense
      fallback={
        <Skeletonize>
          <CategoryView category={placeholderCategory()} slug="all" filters={DEFAULT_SHOP_FILTERS} result={placeholderShopResult()} preview />
        </Skeletonize>
      }
    >
      <CategoryContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function CategoryContent({ params, searchParams }: Pick<PageProps<"/category/[slug]">, "params" | "searchParams">) {
  const { slug } = await params
  // the category is fixed by the path; only `?page=` is read from the query
  const filters = { ...DEFAULT_SHOP_FILTERS, category: slug, page: parseShopFilters(await searchParams).page }
  const [category, result, shop] = await Promise.all([getCategoryBySlug(slug), getShopPage(filters), getStoreSettings()])
  if (!category) notFound()

  return (
    <>
      <CategoryView category={category} slug={category.slug} filters={filters} result={result} />
      <JsonLd
        data={[
          itemListJsonLd(result.fallback ? [] : result.cards, shop, category),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Shop all", path: "/products" },
            { name: category.name, path: `/category/${category.slug}` },
          ]),
        ]}
      />
    </>
  )
}
