import { DEFAULT_SHOP_FILTERS, type ShopFilters } from "./shop-query"

/**
 * SEO facts of one shop list URL. A search or a custom sort is `noindex` (endless near-duplicates) and points at the plain list;
 * `/products?category=x` points at `/category/x`; a list with nothing to show (unknown/empty category: the popular-picks fallback) is noindex; a clamped `?page=99` is described by the page actually served.
 */
export function shopMetadataParts(basePath: string, f: ShopFilters, page: number, totalPages: number, nothingToShow = false): { canonicalPath: string; noindex: boolean; prevPath: string | null; nextPath: string | null } {
  const noindex = Boolean(f.q) || f.sort !== DEFAULT_SHOP_FILTERS.sort || nothingToShow
  const root = basePath === "/products" && f.category !== "all" && !nothingToShow ? `/category/${f.category}` : basePath
  const at = (n: number) => (n > 1 ? `${root}?page=${n}` : root)
  return {
    canonicalPath: at(noindex ? 1 : page),
    noindex,
    prevPath: !noindex && page > 1 ? at(page - 1) : null,
    nextPath: !noindex && page < totalPages ? at(page + 1) : null,
  }
}
