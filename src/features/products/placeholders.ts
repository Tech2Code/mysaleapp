import type { LiveCartLine } from "@/components/store/live-cart"
import type { SearchDiscovery } from "./search-actions"
import type { AdminProductCounts } from "./admin-filters"
import type { ShopPageResult } from "./shop-query"
import type { AdminProductRow, Category, Product, ProductCardData, ProductReview } from "./types"

/**
 * Placeholder data for loading states (rendered inside `<Skeletonize>`; see components/shared/skeletonize.tsx).
 * Only the SHAPE matters: text is hidden by the skeleton CSS, but lengths decide how wide a block is.
 * The one place per entity: add a field to the type, add it here (tsc forces you to).
 */

const NAMES = ["Hand-painted clay diya set", "Macrame wall hanging", "Scented soy candle jar", "Woven jute basket", "Terracotta planter", "Embroidered cushion", "Brass tea-light holder", "Wooden serving tray"]
const CATEGORIES = ["Home decor", "Candles", "Gifts"]

export function placeholderCategory(i = 0): Category {
  return { id: `ph-cat-${i}`, name: CATEGORIES[i % CATEGORIES.length], slug: `ph-cat-${i}`, description: "A short description of this collection", imageUrl: null, sort: i, reviewAspects: [] }
}

export const placeholderCategories = (n = 5): Category[] => Array.from({ length: n }, (_, i) => placeholderCategory(i))

export function placeholderCard(i = 0): ProductCardData {
  const category = placeholderCategory(i)
  return {
    id: `ph-product-${i}`,
    slug: `ph-product-${i}`,
    name: NAMES[i % NAMES.length],
    price: 1299,
    compareAtPrice: null,
    images: [],
    stock: 12,
    category: { name: category.name, slug: category.slug },
  }
}

/** Search dialog suggestions (trending chips + 4 recommended products) while they load. */
export const placeholderSearchDiscovery = (): SearchDiscovery => ({
  trendingTerms: ["Soy candle", "Clay diya", "Brass lamp", "Jute basket"],
  recommended: placeholderCards(4).map((c) => ({ id: c.id, name: c.name, slug: c.slug, price: c.price, compareAtPrice: null, image: null, category: c.category?.name ?? null, inStock: true })),
})

export const placeholderCards = (n = 8): ProductCardData[] => Array.from({ length: n }, (_, i) => placeholderCard(i))

/** The shop list while it loads (one full page of cards). */
export const placeholderShopResult = (n = 12): ShopPageResult => ({ cards: placeholderCards(n), total: n, totalPages: 1, page: 1, fallback: false })

/** A 1x1 inline image: gives photo grids (uploader, gallery) their real number of tiles without a network request. */
const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACw="

export function placeholderProduct(i = 0): Product {
  return {
    ...placeholderCard(i),
    // a typical product has three photos: the uploader / gallery then render the same number of tiles as the real page
    images: [0, 1, 2].map((n) => `${BLANK_IMAGE}#${n}`), // distinct values: they are React keys
    description: "A longer description of the piece, how it is made and what makes it special. It runs over a few lines so the paragraph block has a realistic height on every screen size.",
    categoryId: `ph-cat-${i}`,
    weightGrams: 0,
    shippingClass: "standard",
    shortDescription: "One or two sentences about the piece, shown right under the price.",
    highlights: ["Handmade by skilled artisans", "Made to order in small batches", "Ships within 3 days"],
    specs: [
      { label: "Material", value: "Natural clay" },
      { label: "Size", value: "12 x 8 cm" },
      { label: "Weight", value: "250 g" },
      { label: "Care", value: "Wipe with a dry cloth" },
    ],
    careInstructions: "Wipe gently with a dry cloth.",
    reviewAspects: [],
    isActive: true,
    isFeatured: false,
    seoTitle: null,
    seoDescription: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

/** Rows of the admin Products list while it loads. */
export const placeholderAdminProducts = (n = 12): AdminProductRow[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `ph-product-${i}`,
    name: NAMES[i % NAMES.length],
    slug: `ph-product-${i}`,
    price: 1299,
    stock: 12,
    image: null,
    isActive: true,
    isFeatured: false,
    categoryName: CATEGORIES[i % CATEGORIES.length],
  }))

export const placeholderAdminProductCounts = (): AdminProductCounts => ({ all: 12, active: 10, hidden: 2, featured: 3, "low-stock": 2, "sold-out": 1 })

export const placeholderProducts = (n = 8): Product[] => Array.from({ length: n }, (_, i) => placeholderProduct(i))

export const placeholderCategoriesWithCounts = (n = 5): (Category & { count: number })[] => placeholderCategories(n).map((c, i) => ({ ...c, count: 4 + i }))

/** Two cart lines for the cart / checkout skeleton (the real cart lives in localStorage, unknown until the browser hydrates). */
export const placeholderCartLines = (n = 2): LiveCartLine[] =>
  placeholderCards(n).map((c, i) => ({
    productId: c.id,
    slug: c.slug,
    name: c.name,
    price: c.price,
    image: null,
    quantity: i + 1,
    maxQuantity: 10,
    available: true,
    priceChanged: false,
    weightGrams: 0,
    shippingClass: "standard",
  }))

export const placeholderCategoriesWithProductCount = (n = 5): (Category & { productCount: number })[] => placeholderCategories(n).map((c, i) => ({ ...c, productCount: 3 + i }))

export function placeholderReview(i = 0): ProductReview {
  return {
    id: `ph-review-${i}`,
    productId: "ph-product-0",
    userId: null,
    reviewerName: "Verified Buyer",
    rating: 5 - (i % 2),
    title: "Loved: Craftsmanship, Packaging",
    comment: "Beautiful handmade finish and carefully packed for safe delivery. Looks wonderful in our living room.",
    isVerifiedPurchase: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

export const placeholderReviews = (n = 4): ProductReview[] => Array.from({ length: n }, (_, i) => placeholderReview(i))
