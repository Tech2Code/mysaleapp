import { computePromoDiscount } from "@/features/orders/pricing"
import { formatPrice } from "@/lib/format"
import { expiryNote, daysUntil } from "./promo-expiry"
import type { PublicPromoOffer } from "./types"

/** The two-word promise on an offer card: "10% off · up to ₹200" / "₹150 off". */
export function offerHeadline(offer: PublicPromoOffer): { title: string; cap: string | null } {
  if (offer.discountType === "flat") return { title: `${formatPrice(offer.discountValue)} off`, cap: null }
  return {
    title: `${offer.discountValue}% off`,
    cap: offer.maxDiscountAmount != null ? `up to ${formatPrice(offer.maxDiscountAmount)}` : null,
  }
}

/** "On orders of ₹999 or more" / "No minimum order". */
export function offerMinimum(offer: PublicPromoOffer): string {
  return offer.minOrderAmount > 0 ? `On orders of ${formatPrice(offer.minOrderAmount)} or more` : "No minimum order"
}

/** "Ends today" / "Ends in 3 days" for the last week, else the plain date; null = never expires. */
export function offerValidity(offer: PublicPromoOffer, today: string): string | null {
  if (!offer.expiresAt) return null
  if (daysUntil(offer.expiresAt, today) <= 7) return expiryNote(offer.expiresAt, today)
  const [y, m, d] = offer.expiresAt.split("-").map(Number)
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]
  return `Valid till ${d} ${month} ${y}`
}

export type RankedOffer = {
  offer: PublicPromoOffer
  /** The cart is big enough for this code right now. */
  eligible: boolean
  /** What this code would take off the current cart (0 when not eligible). */
  saving: number
  /** How much more the cart needs to unlock it (0 when eligible). */
  shortfall: number
  /** The single best saving among the eligible offers (only marked when there is a choice). */
  best: boolean
}

/**
 * Orders the offers for the cart: eligible ones first, biggest saving on top; the ones still out of reach after,
 * closest first. The discount maths is the SAME function checkout uses, so the number shown is the number applied.
 */
export function rankOffers(offers: readonly PublicPromoOffer[], subtotal: number): RankedOffer[] {
  const ranked = offers.map((offer) => {
    const saving = computePromoDiscount(offer, subtotal)
    const eligible = saving > 0
    // computePromoDiscount refuses carts of ₹1 or less even without a minimum, so the unlock amount is at least ₹2.
    const need = Math.max(offer.minOrderAmount, 2)
    const shortfall = eligible ? 0 : Math.max(Math.round((need - subtotal) * 100) / 100, 0.01)
    return { offer, eligible, saving, shortfall, best: false }
  })
  ranked.sort((a, b) =>
    a.eligible !== b.eligible ? (a.eligible ? -1 : 1) : a.eligible ? b.saving - a.saving : a.shortfall - b.shortfall
  )
  const eligibleCount = ranked.filter((r) => r.eligible).length
  if (eligibleCount > 1 && ranked[0].saving > ranked[1].saving) ranked[0].best = true
  return ranked
}
