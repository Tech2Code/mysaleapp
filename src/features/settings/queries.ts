import "server-only"
import { cacheLife, cacheTag } from "next/cache"
import { requireAdmin } from "@/features/auth/guards"
import { getPublicSupabase } from "@/lib/supabase/public"
import { getServerSupabase } from "@/lib/supabase/server"
import { formatPhoneDisplay } from "@/lib/format"
import { parseAnnouncements } from "./announcement"
import { DEFAULT_SETTINGS } from "./defaults"
import { isBrandLogoUrl } from "./logo"
import { brandFileReachable, getBrandLogo } from "./logo-default"
import { isThemePresetId, parseCustomTheme } from "./theme"
import { PAYMENT_GATEWAY_PROVIDERS, type PaymentGatewayProvider } from "@/features/orders/types"
import type { PromoCode, PromoDiscountType, StoreSettings } from "./types"

export const SETTINGS_TAG = "settings"

type SettingsRow = {
  delivery_fee: number | string
  free_delivery_above: number | string
  fragile_fee?: number | string | null
  oversized_fee?: number | string | null
  free_weight_grams?: number | null
  extra_weight_fee_per_kg?: number | string | null
  unpaid_order_expiry_hours: number | null
  return_window_days: number | null
  payment_mode?: string | null
  payment_gateway?: string | null
  upi_id: string | null
  upi_payee_name: string | null
  shop_name: string | null
  tagline: string | null
  description: string | null
  seo_keywords: string | null
  announcements?: unknown
  highlight_line: string | null
  hero_badge: string | null
  hero_headline: string | null
  price_note: string | null
  gst_registered: boolean | null
  gstin: string | null
  gst_rate: number | string | null
  legal_name: string | null
  business_address: string | null
  whatsapp_number: string | null
  contact_email: string | null
  contact_phone: string | null
  phone_same_as_whatsapp: boolean | null
  contact_city: string | null
  contact_region: string | null
  contact_pincode?: string | null
  instagram_url: string | null
  facebook_url: string | null
  order_code_prefix: string | null
  theme_preset?: string | null
  theme_custom?: unknown
  logo_url?: string | null
  favicon_url?: string | null
}

/**
 * All owner-editable settings. Cached; refreshed instantly when the admin saves Settings.
 * Required text falls back to the defaults in ./defaults.ts until set; optional details
 * (email, social links…) are simply hidden when empty.
 */
export async function getStoreSettings(): Promise<StoreSettings> {
  "use cache"
  cacheLife("hours")
  cacheTag(SETTINGS_TAG)

  const d = DEFAULT_SETTINGS
  const supabase = getPublicSupabase()
  if (!supabase) return d

  const { data, error } = await supabase.from("store_settings").select("*").maybeSingle<SettingsRow>()
  if (error) {
    // Transient DB error: do not poison the hours-long cache with fallback placeholder settings.
    cacheLife("seconds")
    return d
  }
  if (!data) return d

  const keywords = (data.seo_keywords ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)

  const [logoUrl, faviconUrl] = await Promise.all([
    brandFileReachable(data.logo_url && isBrandLogoUrl(data.logo_url) ? data.logo_url : null),
    brandFileReachable(data.favicon_url && isBrandLogoUrl(data.favicon_url) ? data.favicon_url : null),
  ])
  const brandLogo = getBrandLogo(logoUrl)
  const defaultBrand = getBrandLogo(null)
  const whatsappNumber = data.whatsapp_number ?? d.whatsappNumber
  const phoneSame = data.phone_same_as_whatsapp ?? true

  return {
    shopName: data.shop_name ?? d.shopName,
    tagline: data.tagline ?? d.tagline,
    description: data.description ?? d.description,
    keywords: keywords.length ? keywords : d.keywords,
    announcements: parseAnnouncements(data.announcements),
    highlightLine: data.highlight_line ?? d.highlightLine,
    heroBadge: data.hero_badge ?? d.heroBadge,
    heroHeadline: data.hero_headline ?? d.heroHeadline,
    priceNote: data.price_note,
    gstRegistered: data.gst_registered ?? false,
    gstin: data.gstin,
    gstRate: Number(data.gst_rate ?? 0),
    legalName: data.legal_name,
    businessAddress: data.business_address,
    whatsappNumber,
    email: data.contact_email,
    phone: phoneSame ? formatPhoneDisplay(whatsappNumber) : data.contact_phone,
    phoneSameAsWhatsapp: phoneSame,
    city: data.contact_city,
    region: data.contact_region,
    pincode: data.contact_pincode ?? null,
    instagramUrl: data.instagram_url,
    facebookUrl: data.facebook_url,
    orderCodePrefix: data.order_code_prefix ?? d.orderCodePrefix,
    unpaidOrderExpiryHours: Number(data.unpaid_order_expiry_hours ?? d.unpaidOrderExpiryHours),
    returnWindowDays: Number(data.return_window_days ?? d.returnWindowDays),
    deliveryFee: Number(data.delivery_fee),
    freeDeliveryAbove: Number(data.free_delivery_above),
    fragileFee: Number(data.fragile_fee ?? d.fragileFee),
    oversizedFee: Number(data.oversized_fee ?? d.oversizedFee),
    freeWeightGrams: Number(data.free_weight_grams ?? d.freeWeightGrams),
    extraWeightFeePerKg: Number(data.extra_weight_fee_per_kg ?? d.extraWeightFeePerKg),
    paymentMode: data.payment_mode === "gateway" ? "gateway" : "manual_upi",
    paymentGateway:
      data.payment_gateway && (PAYMENT_GATEWAY_PROVIDERS as readonly string[]).includes(data.payment_gateway)
        ? (data.payment_gateway as PaymentGatewayProvider)
        : d.paymentGateway,
    upiId: data.upi_id,
    upiPayeeName: data.upi_payee_name,
    themePreset: isThemePresetId(data.theme_preset) ? data.theme_preset : d.themePreset,
    themeCustom: parseCustomTheme(data.theme_custom) ?? d.themeCustom,
    logoUrl,
    faviconUrl,
    brandLogoSrc: brandLogo.webSrc,
    defaultLogoSrc: defaultBrand.webSrc,
    defaultFaviconSrc: defaultBrand.hasFavicon ? "/brand/favicon.png" : null,
    brandLogoReady: brandLogo.ready,
  }
}

type PromoCodeRow = {
  id: string
  code: string
  description: string | null
  discount_type: PromoDiscountType
  discount_value: number | string
  min_order_amount: number | string
  max_discount_amount: number | string | null
  max_uses: number | null
  used_count: number
  is_active: boolean
  is_public: boolean
  expires_at: string | null
  created_at: string
}

export async function listPromoCodes(): Promise<PromoCode[]> {
  const adminCheck = requireAdmin()
  const supabase = await getServerSupabase()
  const [, { data, error }] = await Promise.all([
    adminCheck,
    supabase
      .from("promo_codes")
      .select("id, code, description, discount_type, discount_value, min_order_amount, max_discount_amount, max_uses, used_count, is_active, is_public, expires_at, created_at")
      .order("created_at", { ascending: false })
      .limit(500) // promo codes are few; the cap just keeps the settings page bounded
      .returns<PromoCodeRow[]>(),
  ])
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    code: r.code,
    description: r.description,
    discountType: r.discount_type,
    discountValue: Number(r.discount_value),
    minOrderAmount: Number(r.min_order_amount ?? 0),
    maxDiscountAmount: r.max_discount_amount == null ? null : Number(r.max_discount_amount),
    maxUses: r.max_uses,
    usedCount: Number(r.used_count ?? 0),
    isActive: Boolean(r.is_active),
    isPublic: Boolean(r.is_public),
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  }))
}
