"use client"

import { AlertTriangleIcon, ArrowRightIcon, ShoppingBagIcon, Trash2Icon } from "lucide-react"
import { AnimatePresence } from "motion/react"
import * as m from "motion/react-m"
import Link from "next/link"
import { PriceBreakdown } from "@/components/shared/price-breakdown"
import { buttonVariants } from "@/components/ui/button"
import { Skeletonize } from "@/components/shared/skeletonize"
import { calculateCharges, formatWeightGrams } from "@/features/orders/pricing"
import { placeholderCartLines } from "@/features/products/placeholders"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import { cartLineKey, MAX_QTY_PER_ITEM, useCart } from "@/store/cart"
import { FreeShippingBar } from "./cart-drawer"
import styles from "./cart.module.css"
import { useLiveCart, type LiveCartLine, type LiveProduct } from "./live-cart"
import { ProductImage } from "./product-image"
import { QuantityStepper } from "./quantity-stepper"
import { useStoreSettings } from "./store-settings-provider"

/** `preview`: render the placeholder cart as-is; loading.tsx wraps it in <Skeletonize> (the browser cart is not known yet). Before hydration it wraps itself. */
/** `picks` = a few in-stock products shown when the cart is empty (chosen on the server, so the page needs no catalogue). */
export function CartView({ picks, preview = false }: { picks: LiveProduct[]; preview?: boolean }) {
  const { ready, lines, hasUnavailable, subtotal, charges } = useLiveCart()
  const settings = useStoreSettings()
  const setQuantity = useCart((s) => s.setQuantity)
  const remove = useCart((s) => s.remove)

  if (!ready || preview) {
    const placeholder = placeholderCartLines()
    const layout = <CartLayout lines={placeholder} hasUnavailable={false} subtotal={calculateCharges(placeholder, settings).subtotal} charges={calculateCharges(placeholder, settings)} paymentMode={settings.paymentMode} />
    return preview ? layout : <Skeletonize>{layout}</Skeletonize>
  }

  if (lines.length === 0) {
    // Empty cart: offer a few in-stock products instead of a dead end
    return (
      <div className={styles.cartEmptyBox}>
        <div className={styles.emptyIconCircle}>
          <ShoppingBagIcon className={styles.emptyCartBagIcon} />
        </div>
        <p className={styles.emptyCartTitle}>Your cart is empty</p>
        <Link href="/products" className={cn(buttonVariants({ size: "lg" }), styles.emptyCartBtn)}>
          Start shopping
        </Link>
        {picks.length > 0 && (
          <section aria-labelledby="cart-picks-heading" className={styles.emptyPicks}>
            <h2 id="cart-picks-heading" className={styles.emptyPicksTitle}>Popular right now</h2>
            <ul className={styles.emptyPicksGrid}>
              {picks.map((p) => (
                <li key={p.id}>
                  <Link href={`/products/${p.slug}`} className={styles.emptyPickLink}>
                    <span className={styles.emptyPickThumb}>
                      <ProductImage src={p.images[0] ?? null} alt={p.name} sizes="(min-width: 640px) 160px, 45vw" />
                    </span>
                    <span className={styles.emptyPickName}>{p.name}</span>
                    <span className={styles.emptyPickPrice}>{formatPrice(p.price)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )
  }

  return <CartLayout lines={lines} hasUnavailable={hasUnavailable} subtotal={subtotal} charges={charges} paymentMode={settings.paymentMode} onQuantity={setQuantity} onRemove={remove} />
}

function CartLayout({
  lines,
  hasUnavailable,
  subtotal,
  charges,
  paymentMode = "manual_upi",
  onQuantity,
  onRemove,
}: {
  lines: LiveCartLine[]
  hasUnavailable: boolean
  subtotal: number
  charges: ReturnType<typeof calculateCharges>
  paymentMode?: "manual_upi" | "gateway"
  onQuantity?: (productId: string, quantity: number) => void
  onRemove?: (productId: string) => void
}) {
  const totalItems = lines.reduce((n, l) => n + l.quantity, 0)
  const availableItems = lines.filter((l) => l.available).reduce((n, l) => n + l.quantity, 0)

  return (
    <div className={styles.cartLayoutGrid}>
      <div className={styles.cartItemsPanel}>
        <div className={styles.panelHeaderRow}>
          <h2 className={styles.panelHeading}>
            Cart items
            <span className={styles.itemCountPill}>
              {totalItems} item{totalItems === 1 ? "" : "s"}
            </span>
          </h2>
          <Link href="/products" className={styles.continueShoppingLink}>
            Continue shopping
          </Link>
        </div>

        {hasUnavailable && (
          <p className={styles.unavailableAlert}>
            <AlertTriangleIcon className={styles.alertIcon} />
            Some items are sold out or no longer available. Please remove them to continue.
          </p>
        )}
        <ul className={styles.cartLinesList}>
          <AnimatePresence initial={false}>
            {lines.map((item) => {
              const lineKey = cartLineKey(item)
              return (
                <m.li
                  key={lineKey}
                  layout
                  exit={{ opacity: 0, x: -40 }}
                  className={cn(styles.cartLineRow, !item.available && styles.cartLineUnavailable)}
                >
                  <Link
                    href={`/products/${item.slug}`}
                    prefetch={item.slug.startsWith("ph-") ? false : undefined}
                    className={styles.lineThumbLink}
                  >
                    <ProductImage src={item.image} alt={item.name} sizes="112px" />
                  </Link>
                  <div className={styles.lineBody}>
                    <div className={styles.lineHeader}>
                      <div className={styles.lineTitleGroup}>
                        <Link href={`/products/${item.slug}`} prefetch={item.slug.startsWith("ph-") ? false : undefined} className={styles.lineNameLink}>
                          {item.name}
                        </Link>
                        {item.variantLabel && <span className={styles.variantPill}>{item.variantLabel}</span>}
                        <p className={styles.linePriceSub}>
                          {item.available ? formatPrice(item.price) : "Unavailable"}
                          {item.priceChanged && <span className={styles.priceChangedTag}>(price updated)</span>}
                        </p>
                        {item.available && (item.shippingClass !== "standard" || item.weightGrams > 0) && (
                          <p className={styles.shippingClassPill}>
                            {[
                              item.shippingClass === "oversized" ? "Large / bulky" : item.shippingClass === "fragile" ? "Fragile" : null,
                              item.weightGrams > 0 ? `${formatWeightGrams(item.weightGrams)} each` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemove?.(lineKey)}
                        className={styles.lineRemoveBtn}
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2Icon className={styles.trashIcon} />
                      </button>
                    </div>
                    {item.available && (
                      <div className={styles.lineFooter}>
                        <QuantityStepper
                          label={item.name}
                          value={item.quantity}
                          max={Math.min(item.maxQuantity, MAX_QTY_PER_ITEM)}
                          onChange={(q) => onQuantity?.(lineKey, q)}
                        />
                        <span className={styles.lineSubtotalText}>{formatPrice(item.price * item.quantity)}</span>
                      </div>
                    )}
                  </div>
                </m.li>
              )
            })}
          </AnimatePresence>
        </ul>
      </div>

      <aside className={styles.summarySidebar}>
        <h2 className={styles.summaryHeading}>
          Order summary
          <span className={styles.summaryItemCount}>
            {availableItems} item{availableItems === 1 ? "" : "s"}
          </span>
        </h2>
        <FreeShippingBar subtotal={subtotal} />
        <PriceBreakdown {...charges} itemCount={availableItems} />
        <p className={styles.upiNoteBox}>
          {paymentMode === "gateway" ? (
            <>
              <span className={styles.upiNoteStrong}>Secure online payment at checkout.</span> Pay via UPI, card, or netbanking for instant confirmation. Cash on delivery isn&apos;t available.
            </>
          ) : (
            <>
              <span className={styles.upiNoteStrong}>Instant UPI payment at checkout.</span> Order is placed once you submit your UTR. Cash on delivery isn&apos;t available.
            </>
          )}
        </p>
        <Link
          href="/checkout"
          aria-disabled={hasUnavailable}
          tabIndex={hasUnavailable ? -1 : undefined}
          onClick={(e) => {
            if (hasUnavailable) e.preventDefault()
          }}
          className={cn(
            buttonVariants({ size: "lg" }),
            styles.proceedCheckoutBtn,
            hasUnavailable && styles.proceedCheckoutDisabled
          )}
        >
          Proceed to checkout <ArrowRightIcon className={styles.proceedArrow} />
        </Link>
      </aside>

      <div data-mobile-cart-bar className={styles.mobileCartBar}>
        <div className={styles.mobileCartTotalCol}>
          <span className={styles.mobileCartTotalLabel}>Total ({availableItems})</span>
          <span className={styles.mobileCartTotalVal}>{formatPrice(charges.total)}</span>
        </div>
        <Link
          href="/checkout"
          aria-disabled={hasUnavailable}
          tabIndex={hasUnavailable ? -1 : undefined}
          onClick={(e) => {
            if (hasUnavailable) e.preventDefault()
          }}
          className={cn(
            buttonVariants({ size: "lg" }),
            styles.mobileCartCheckoutBtn,
            hasUnavailable && styles.proceedCheckoutDisabled
          )}
        >
          Checkout <ArrowRightIcon className={styles.proceedArrow} />
        </Link>
      </div>
    </div>
  )
}
