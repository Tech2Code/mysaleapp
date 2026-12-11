import { z } from "zod"
import { PAYMENT_GATEWAY_PROVIDERS, PAYMENT_MODES } from "@/features/orders/types"
import { ANNOUNCEMENT_PAGE_IDS, MAX_ANNOUNCEMENTS } from "./announcement"
import { isBrandLogoUrl } from "./logo"
import { DEFAULT_THEME_PRESET, HEX_COLOR_PATTERN, THEME_PRESET_IDS } from "./theme"
import { normalizeIndianPhone } from "@/lib/format"
import { LIMITS, PATTERNS, todayIST, v } from "@/lib/validation"
import { hasMaxTwoDecimals, requiredNumber } from "@/lib/zod-helpers"

/** 10-digit Indian numbers (including +91 / 0 prefixes) get 91 added; anything else must already include the country code. */
export function normalizeWhatsappNumber(input: string): string {
  const indian = normalizeIndianPhone(input)
  if (indian) return `91${indian}`
  return input.replace(/\D/g, "")
}

/** 2-digit state code + PAN + entity number + Z + check character. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

export const storeSettingsSchema = z.object({
  // ---- Shop profile & SEO ----
  shopName: z
    .string()
    .trim()
    .min(LIMITS.shopName.min, "Enter your shop name")
    .max(LIMITS.shopName.max, `Keep it under ${LIMITS.shopName.max} characters`),
  tagline: z
    .string()
    .trim()
    .min(LIMITS.tagline.min, "Enter a short tagline")
    .max(LIMITS.tagline.max, `Keep it under ${LIMITS.tagline.max} characters`),
  description: z
    .string()
    .trim()
    .min(LIMITS.shopDescription.min, "Write a sentence or two")
    .max(LIMITS.shopDescription.max, `Keep it under ${LIMITS.shopDescription.max} characters (Google shows about 155)`),
  /** Comma-separated; split when read. */
  keywords: z.string().trim().max(LIMITS.keywords.max, "Too long"),
  announcements: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        text: z.string().trim().min(1, "Write the message").max(LIMITS.announcement.max, `Keep it under ${LIMITS.announcement.max} characters`),
        pages: z.array(z.enum(ANNOUNCEMENT_PAGE_IDS)).min(1, "Pick at least one page"),
        enabled: z.boolean(),
      })
    )
    .max(MAX_ANNOUNCEMENTS),
  /** Empty = use the built-in default text. */
  highlightLine: v.optionalText(LIMITS.highlightText.max).pipe(z.string().min(LIMITS.highlightText.min, "Too short").nullable()),
  heroBadge: v.optionalText(LIMITS.highlightText.max).pipe(z.string().min(LIMITS.highlightText.min, "Too short").nullable()),
  /** Home headline; commas split it into lines and the 2nd clause is highlighted. Empty = built-in default. */
  heroHeadline: v.optionalText(LIMITS.heroHeadline.max).pipe(z.string().min(LIMITS.heroHeadline.min, "Too short").nullable()),
  priceNote: v.optionalText(LIMITS.priceNote.max).pipe(z.string().min(LIMITS.priceNote.min, "Too short").nullable()),

  // ---- Tax & invoices ----
  gstRegistered: z.boolean(),
  gstin: z.preprocess(
    (x) => (typeof x === "string" ? x.trim().toUpperCase() || null : x),
    z.string().max(32, "Too long").nullable()
  ),
  gstRate: v.money(LIMITS.gstRate.max, "Enter the GST rate, e.g. 12"),
  legalName: v.optionalText(LIMITS.legalName.max),
  businessAddress: v.optionalText(LIMITS.businessAddress.max),

  // ---- Contact ----
  whatsappNumber: z
    .string()
    .transform(normalizeWhatsappNumber)
    .refine(
      (n) => /^[1-9]\d+$/.test(n) && n.length >= LIMITS.intlPhone.min && n.length <= LIMITS.intlPhone.max,
      "Enter a valid 10-digit WhatsApp number"
    ),
  /** true = calling number is the WhatsApp number; `phone` is then ignored. */
  phoneSameAsWhatsapp: z.boolean(),
  email: v.optionalEmail(),
  phone: z.preprocess(
    (x) => (typeof x === "string" ? x.trim() || null : x),
    z.string().max(LIMITS.displayPhone.max, "Too long").nullable()
  ),
  city: v.optionalText(LIMITS.city.max),
  region: v.optionalText(LIMITS.region.max),
  pincode: z.preprocess(
    (x) => (typeof x === "string" ? x.replace(/\D/g, "").slice(0, LIMITS.pincode) || null : x),
    z
      .string()
      .regex(PATTERNS.pincode, "Enter a valid 6-digit pincode")
      .nullable()
  ),
  instagramUrl: v.optionalUrl("Instagram link"),
  facebookUrl: v.optionalUrl("Facebook link"),

  // ---- Orders ----
  orderCodePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(PATTERNS.orderPrefix, `${LIMITS.orderPrefix.min} to ${LIMITS.orderPrefix.max} letters, like KK`),

  unpaidOrderExpiryHours: v.wholeNumber(LIMITS.unpaidExpiryHours.max, "Enter hours (0 = never cancel)"),
  returnWindowDays: v.wholeNumber(LIMITS.returnWindowDays.max, "Enter days (0 = no returns)"),

  // ---- Delivery & smart handling ----
  deliveryFee: v.money(LIMITS.deliveryFee.max, "Enter the delivery charge"),
  freeDeliveryAbove: v.money(LIMITS.money.max, "Enter an amount (0 = never free)"),
  fragileFee: v.money(LIMITS.deliveryFee.max, "Enter the fragile packaging fee (0 = free)"),
  oversizedFee: v.money(LIMITS.deliveryFee.max, "Enter the bulky handling fee (0 = free)"),
  freeWeightGrams: v.wholeNumber(LIMITS.weightGrams.max, "Enter base weight in grams"),
  extraWeightFeePerKg: v.money(LIMITS.deliveryFee.max, "Enter the rate per extra kg (0 = free)"),

  // ---- Payment ----
  paymentMode: z.enum(PAYMENT_MODES).default("manual_upi"),
  paymentGateway: z.enum(PAYMENT_GATEWAY_PROVIDERS).default("razorpay"),
  upiId: z.preprocess(
    (x) => (typeof x === "string" && x.trim() === "" ? null : x),
    v.upiId().nullable()
  ),
  upiPayeeName: v.optionalText(LIMITS.payeeName.max).pipe(
    z.string().min(LIMITS.payeeName.min, "Too short").nullable()
  ),

  // ---- Appearance / Unified Theme ----
  themePreset: z.enum(THEME_PRESET_IDS).default(DEFAULT_THEME_PRESET),
  themeCustom: z
    .object({
      primary: z.string().trim().max(16),
      background: z.string().trim().max(16),
      foreground: z.string().trim().max(16),
    })
    .nullable()
    .optional()
    .default(null),
  /** Empty = built-in glyph. Must be one of our own uploaded logo files. */
  logoUrl: z.preprocess(
    (x) => (typeof x === "string" && x.trim() === "" ? null : x),
    z.string().refine(isBrandLogoUrl, "Upload the logo with the uploader").nullable()
  ).default(null),
  /** Empty = the tab icon is made from the logo. */
  faviconUrl: z.preprocess(
    (x) => (typeof x === "string" && x.trim() === "" ? null : x),
    z.string().refine(isBrandLogoUrl, "Upload the favicon with the uploader").nullable()
  ).default(null),
}).superRefine((s, ctx) => {
  if (s.themePreset === "custom") {
    const custom = s.themeCustom
    if (!custom || !HEX_COLOR_PATTERN.test(custom.primary)) {
      ctx.addIssue({ code: "custom", path: ["themeCustom", "primary"], message: "Use a 6-digit hex color like #B84A27" })
    }
    if (!custom || !HEX_COLOR_PATTERN.test(custom.background)) {
      ctx.addIssue({ code: "custom", path: ["themeCustom", "background"], message: "Use a 6-digit hex color like #FAF8F5" })
    }
    if (!custom || !HEX_COLOR_PATTERN.test(custom.foreground)) {
      ctx.addIssue({ code: "custom", path: ["themeCustom", "foreground"], message: "Use a 6-digit hex color like #231B17" })
    }
  }
  if (!s.phoneSameAsWhatsapp && s.phone) {
    const res = v.optionalDisplayPhone().safeParse(s.phone)
    if (!res.success) {
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: res.error.issues[0]?.message ?? "Enter a valid phone number",
      })
    }
  }
  if (!s.gstRegistered) return
  if (!s.gstin) {
    ctx.addIssue({ code: "custom", path: ["gstin"], message: "Enter your GSTIN" })
  } else if (!GSTIN_PATTERN.test(s.gstin)) {
    ctx.addIssue({
      code: "custom",
      path: ["gstin"],
      message: `Enter the ${LIMITS.gstin}-character GSTIN`,
    })
  }
  if (!(s.gstRate > 0)) ctx.addIssue({ code: "custom", path: ["gstRate"], message: "Enter the GST rate, e.g. 12" })
})

export type StoreSettingsInput = z.input<typeof storeSettingsSchema>
export type StoreSettingsValues = z.output<typeof storeSettingsSchema>

void requiredNumber

export const PROMO_CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/

const optionalPositiveMoney = (max: number, label: string) =>
  z.preprocess(
    (x) => (x === "" || x == null ? null : typeof x === "string" ? Number(x.trim()) : x),
    z
      .number({ error: label })
      .positive(label)
      .max(max, `At most ₹${max.toLocaleString("en-IN")}`)
      .refine(hasMaxTwoDecimals, "Up to 2 decimal places")
      .nullable()
  )

const optionalPositiveInt = (max: number, label: string) =>
  z.preprocess(
    (x) => (x === "" || x == null ? null : typeof x === "string" ? Number(x.trim()) : x),
    z
      .number({ error: label })
      .int("Enter a whole number")
      .positive(label)
      .max(max, `At most ${max.toLocaleString("en-IN")}`)
      .nullable()
  )

/** Everything about a promo code except its code and expiry (shared by create and edit). */
const promoTerms = {
  description: v.optionalText(140),
  discountType: z.enum(["percent", "flat"]),
  discountValue: v.money(50000, "Enter the discount value"),
  minOrderAmount: v.money(LIMITS.money.max, "Enter the minimum order amount (0 = none)"),
  maxDiscountAmount: optionalPositiveMoney(50000, "Enter a positive maximum discount cap"),
  maxUses: optionalPositiveInt(100000, "Enter a positive usage limit"),
  /** Listed to customers at checkout ("Show to customers"). */
  isPublic: z.boolean().default(false),
}

const blankToNull = (x: unknown) => (typeof x === "string" && x.trim() === "" ? null : x)
const futureExpiry = z.preprocess(blankToNull, v.isoDate().refine((d) => d >= todayIST(), "Pick today or a future expiry date").nullable())

function checkPromoTerms(
  val: { discountType: "percent" | "flat"; discountValue: number; minOrderAmount: number },
  ctx: z.RefinementCtx
) {
  if (val.discountValue <= 0) {
    ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Discount must be greater than 0" })
  }
  if (val.discountType === "percent" && (val.discountValue < 1 || val.discountValue > 90)) {
    ctx.addIssue({
      code: "custom",
      path: ["discountValue"],
      message: "Percentage discount must be between 1% and 90%",
    })
  }
  if (val.discountType === "flat" && val.minOrderAmount <= val.discountValue) {
    ctx.addIssue({
      code: "custom",
      path: ["minOrderAmount"],
      message: "Minimum order must be greater than the flat ₹ discount",
    })
  }
}

export const createPromoCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(PROMO_CODE_PATTERN, "Use 3–24 letters, numbers, hyphens or underscores (e.g. WELCOME10)"),
    ...promoTerms,
    expiresAt: futureExpiry,
  })
  .superRefine(checkPromoTerms)

export type CreatePromoCodeInput = z.input<typeof createPromoCodeSchema>
export type CreatePromoCodeValues = z.output<typeof createPromoCodeSchema>

/**
 * Edit a promo code (the code itself never changes: past orders and links refer to it). The expiry may stay in the past
 * only when it is unchanged (an expired code can still have its text edited); `updatePromoCode` enforces that against the stored value.
 */
export const updatePromoCodeSchema = z
  .object({
    id: z.uuid(),
    ...promoTerms,
    expiresAt: z.preprocess(blankToNull, v.isoDate().nullable()),
  })
  .superRefine(checkPromoTerms)

/** The edit form's own schema: the code is shown (read-only) and the id is added when saving. */
export const editPromoCodeFormSchema = z
  .object({
    code: createPromoCodeSchema.shape.code,
    ...promoTerms,
    expiresAt: z.preprocess(blankToNull, v.isoDate().nullable()),
  })
  .superRefine(checkPromoTerms)

export type UpdatePromoCodeInput = z.input<typeof updatePromoCodeSchema>
export type UpdatePromoCodeValues = z.output<typeof updatePromoCodeSchema>

/** Change only the validity of a code ("Extend"): a new date from today on, or `null` = never expires. */
export const extendPromoCodeSchema = z.object({
  id: z.uuid(),
  expiresAt: futureExpiry,
  /** Also switch the code back on when it was disabled. */
  enable: z.boolean().default(false),
})

export type ExtendPromoCodeValues = z.output<typeof extendPromoCodeSchema>

export const togglePromoCodeSchema = z.object({
  id: z.uuid(),
  isActive: z.boolean(),
})

export const deletePromoCodeSchema = z.object({
  id: z.uuid(),
})
