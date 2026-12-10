/** One ranking for every storefront category list (desktop dropdown, mobile drawer, footer). Pure so it is testable. */
export function rankByPopularity<T extends { popularity?: number }>(categories: readonly T[]): T[] {
  // Array.sort is stable: ties keep the admin-chosen order.
  return [...categories].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
}
