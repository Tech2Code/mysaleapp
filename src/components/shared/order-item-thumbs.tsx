import { ProductImage } from "@/components/store/product-image"
import type { OrderItem } from "@/features/orders/types"
import { cn } from "@/lib/utils"
import styles from "./order-item-thumbs.module.css"

type ThumbItem = Pick<OrderItem, "name" | "image" | "quantity">

/** Names and quantities for assistive tech and the hover tooltip ("Brass lamp ×2, Vase ×1"). */
function summarize(items: ThumbItem[]): string {
  return items.map((i) => `${i.name} ×${i.quantity}`).join(", ")
}

/**
 * ONE square photo box for the whole order; everything is managed inside it:
 *  - 1 product: the photo (with a "×N" tag when more than one unit);
 *  - 2 products: split in two;
 *  - 3 products: one big photo and two small ones;
 *  - 4 or more: a 2×2 grid, the 4th box saying "+N" when there are more than 4.
 * The full product list is the box's label and tooltip, so nothing is lost for screen readers.
 */
export function OrderItemThumbs({ items, size = "sm" }: { items: ThumbItem[]; size?: "sm" | "md" }) {
  if (items.length === 0) return null
  const summary = summarize(items)
  const count = Math.min(items.length, 4)
  const shown = items.length > 4 ? items.slice(0, 3) : items.slice(0, 4)
  const extra = items.length - 3

  return (
    <span
      className={cn(styles.thumb, size === "md" && styles.thumbMd)}
      data-count={count}
      role="img"
      aria-label={summary}
      title={summary}
    >
      {shown.map((item, idx) => (
        <span key={idx} className={styles.thumbCell}>
          <ProductImage src={item.image} alt="" sizes={items.length === 1 ? "56px" : "32px"} />
        </span>
      ))}
      {items.length > 4 && (
        <span className={cn(styles.thumbCell, styles.thumbMore)} aria-hidden>
          +{extra}
        </span>
      )}
      {items.length === 1 && items[0].quantity > 1 && <span className={styles.thumbQty}>×{items[0].quantity}</span>}
    </span>
  )
}
