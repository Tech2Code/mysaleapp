"use client"

import { Pagination } from "@/components/shared/pagination"
import { PRODUCTS_PER_PAGE, type ShopPageResult } from "@/features/products/shop-query"
import styles from "./product-browser.module.css"
import { ProductCard } from "./product-card"

/** One page of products, exactly as the server rendered it (`?page=N`); the page buttons navigate, nothing is appended while scrolling. */
export function ShopResults({ result, onPageChange }: { result: ShopPageResult; onPageChange: (page: number) => void }) {
  return (
    <>
      <div className={styles.browserGrid}>
        {result.cards.map((p, i) => (
          <div key={p.id}>
            <ProductCard product={p} priority={i < 4} />
          </div>
        ))}
      </div>
      {!result.fallback && (
        <Pagination page={result.page} totalPages={result.totalPages} totalItems={result.total} pageSize={PRODUCTS_PER_PAGE} onPageChange={onPageChange} />
      )}
    </>
  )
}
