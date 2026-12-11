import type { Announcement } from "./announcement"
import type { PaymentGatewayProvider, PaymentMode } from "@/features/orders/types"
import type { CustomThemeColors, ThemePresetId } from "./theme"

/**
 * Everything the shop owner can change from Admin → Settings, without touching code.
 * Defaults live in ./defaults.ts and are used until a value is saved.
 */
export type StoreSettings = {
  // ---- Shop profile & SEO ----
  shopName: string
  tagline: string
  description: string
  /** Search keywords for Google (meta keywords + structured data). */
  keywords: string[]
  /** Banner messages shown at the top of the store, each on its own pages (see features/settings/announcement.ts). */
  announcements: Announcement[]
  /** First perk on every product page, e.g. "Handmade by skilled artisans". */
  highlightLine: string
  /** Small badge above the home page headline, e.g. "Handmade in India · Made to be gifted". */
  heroBadge: string
  /** Big headline on the home page. Commas split it into lines; the 2nd clause is highlighted. */
  heroHeadline: string
  /** Small line under the price on product pages. null = none (or "Inclusive of all taxes" once GST is on). */
  priceNote: string | null

  // ---- Tax & invoices ----
  /** Turn on after getting a GSTIN: invoices become Tax Invoices and prices are shown as tax-inclusive. */
  gstRegistered: boolean
  /** 15-character GSTIN. Required when gstRegistered. */
  gstin: string | null
  /** GST percent that is already INCLUDED in every price (e.g. 12). Used on the Tax Invoice. */
  gstRate: number
  /** Name printed on invoices if different from the shop name. */
  legalName: string | null
  /** Seller address printed on invoices. Falls back to city / state. */
  businessAddress: string | null

  // ---- Contact ----
  /** Digits with country code, e.g. 919876543210. Used for every WhatsApp link. */
  whatsappNumber: string
  email: string | null
  /** Number customers can call, display format e.g. "+91 98765 43210". Same as WhatsApp unless the owner set another. */
  phone: string | null
  /** true = the calling number is the WhatsApp number (default). false = `phone` is a separate number. */
  phoneSameAsWhatsapp: boolean
  city: string | null
  region: string | null
  pincode: string | null
  instagramUrl: string | null
  facebookUrl: string | null

  // ---- Orders ----
  /** Letters before the order number, e.g. "KK" → KK-7F3K9Q. */
  orderCodePrefix: string
  /** Unpaid orders are cancelled automatically after this many hours (stock goes back on sale). 0 = never. */
  unpaidOrderExpiryHours: number
  /** Customers can ask for a return within this many days after delivery. 0 = returns are not accepted. */
  returnWindowDays: number

  // ---- Delivery & smart handling ----
  /** Flat standard delivery charge (₹) added to every order unless waived by freeDeliveryAbove. */
  deliveryFee: number
  /** Orders at or above this item subtotal (₹) get free standard delivery. 0 = delivery is never free. */
  freeDeliveryAbove: number
  /** Extra protective packaging fee (₹) applied ONCE per order when the cart contains fragile items. 0 = free. */
  fragileFee: number
  /** Special courier handling fee (₹) applied ONCE per order when the cart contains large / bulky items. 0 = free. */
  oversizedFee: number
  /** Parcel weight (g) included in standard delivery before heavy-parcel courier slabs kick in (e.g. 1000 = 1 kg). */
  freeWeightGrams: number
  /** Heavy-parcel courier rate (₹) per additional started kg (1000 g) above freeWeightGrams. 0 = no weight surcharge. */
  extraWeightFeePerKg: number

  // ---- Payment ----
  /** "manual_upi" (₹0 gateway fee, UTR verification) or "gateway" (auto-verified online checkout). */
  paymentMode: PaymentMode
  /** Selected provider when paymentMode === "gateway". */
  paymentGateway: PaymentGatewayProvider
  /** UPI ID customers pay to (e.g. "shop@okhdfcbank"). null until set. */
  upiId: string | null
  /** Name shown in the customer's UPI app when paying. */
  upiPayeeName: string | null

  // ---- Appearance / Unified Theme ----
  /** Selected preset ID (one of 8 curated presets, or "custom"). Applied across both Storefront & Admin. */
  themePreset: ThemePresetId
  /** 3 brand colors when themePreset === "custom" (auto-derives dark mode & surface tints). */
  themeCustom: CustomThemeColors | null
  /** Owner-uploaded logo (public storage URL) used for the favicon, app icons, share image and header mark. null = built-in glyph. */
  logoUrl: string | null
  /** Optional owner-uploaded browser-tab icon. null = the tab icon is made from the logo / default files. */
  faviconUrl: string | null
  /** Logo actually shown in the header etc.: the admin upload, else the offline default `/brand/logo.png`, else null (generated glyph). Read-only, not a form field. */
  brandLogoSrc: string | null
  /** The offline default logo (`/brand/logo.png`) when public/brand has one, else null: what shows when nothing is uploaded. */
  defaultLogoSrc: string | null
  /** The offline default favicon (`/brand/favicon.png`) when public/brand has one, else null. */
  defaultFaviconSrc: string | null
  /** True when `brandLogoSrc` is the finished-badge default (no extra frame around it). */
  brandLogoReady: boolean
}

export type PromoDiscountType = "percent" | "flat"

export type PromoCode = {
  id: string
  code: string
  description: string | null
  discountType: PromoDiscountType
  discountValue: number
  minOrderAmount: number
  maxDiscountAmount: number | null
  maxUses: number | null
  usedCount: number
  isActive: boolean
  /** Listed to customers at checkout ("Show to customers"). */
  isPublic: boolean
  /** ISO date YYYY-MM-DD in IST, or null for no expiry. */
  expiresAt: string | null
  createdAt: string
}

/** What a customer may see of a public promo code (no usage counters). */
export type PublicPromoOffer = {
  code: string
  description: string | null
  discountType: PromoDiscountType
  discountValue: number
  minOrderAmount: number
  maxDiscountAmount: number | null
  /** ISO date YYYY-MM-DD in IST, or null for no expiry. */
  expiresAt: string | null
}
