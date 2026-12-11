"use server"

import { revalidatePath, updateTag } from "next/cache"
import { z } from "zod"
import { assertAdmin } from "@/features/auth/guards"
import { isGatewayConfigured } from "@/features/orders/payment-gateway"
import { PAYMENT_GATEWAY_LABEL } from "@/features/orders/types"
import { logAdminAction } from "@/features/security/audit"
import { fail, type ActionResult } from "@/lib/action-result"
import { runInBackground } from "@/lib/background"
import { changedColumns } from "@/lib/changed-columns"
import { getServerSupabase } from "@/lib/supabase/server"
import { BRAND_LOGO_FOLDER, brandLogoStoragePath } from "./logo"
import { SETTINGS_TAG } from "./queries"
import { ANNOUNCEMENT_PAGE_IDS } from "./announcement"
import { parseCustomTheme } from "./theme"
import { todayIST } from "@/lib/validation"
import {
  createPromoCodeSchema,
  deletePromoCodeSchema,
  extendPromoCodeSchema,
  storeSettingsSchema,
  togglePromoCodeSchema,
  updatePromoCodeSchema,
} from "./schema"

/**
 * Brand uploads that were never saved (a abandoned upload, a replaced file) are removed here, on the server, never from the browser.
 * Only files older than 10 minutes that neither the logo nor the favicon uses are deleted, so another tab's pending upload is safe.
 */
async function pruneOrphanBrandFiles(supabase: Awaited<ReturnType<typeof getServerSupabase>>, inUse: (string | null)[]): Promise<void> {
  try {
    const keep = new Set(inUse.map((u) => brandLogoStoragePath(u)).filter((p): p is string => !!p))
    const { data } = await supabase.storage.from("product-images").list(BRAND_LOGO_FOLDER, { limit: 100 })
    const old = Date.now() - 10 * 60_000
    const doomed = (data ?? [])
      .filter((f) => f.id !== null && !keep.has(`${BRAND_LOGO_FOLDER}/${f.name}`) && Date.parse(f.created_at ?? "") < old)
      .map((f) => `${BRAND_LOGO_FOLDER}/${f.name}`)
    if (doomed.length) await supabase.storage.from("product-images").remove(doomed)
  } catch {
    /* best effort: a leftover file is harmless */
  }
}

export async function saveStoreSettings(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = storeSettingsSchema.safeParse(input)
  if (!parsed.success) {
    return fail("Please fix the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  }
  const s = parsed.data

  if (s.paymentMode === "gateway" && !isGatewayConfigured(s.paymentGateway)) {
    return fail(
      `${PAYMENT_GATEWAY_LABEL[s.paymentGateway]} server keys aren't configured in environment variables yet. Keep Direct UPI active until keys are added (see payment-gateway-setup.md).`,
      { paymentMode: ["Configure server API keys first"] }
    )
  }

  const supabase = await getServerSupabase()
  const basePayload = {
    shop_name: s.shopName,
    tagline: s.tagline,
    description: s.description,
    seo_keywords: s.keywords || null,
    highlight_line: s.highlightLine,
    hero_badge: s.heroBadge,
    hero_headline: s.heroHeadline,
    price_note: s.priceNote,
    gst_registered: s.gstRegistered,
    gstin: s.gstin,
    gst_rate: s.gstRate,
    legal_name: s.legalName,
    business_address: s.businessAddress,
    whatsapp_number: s.whatsappNumber,
    contact_email: s.email,
    // a separate calling number is stored only when the toggle is off
    contact_phone: s.phoneSameAsWhatsapp ? null : s.phone,
    phone_same_as_whatsapp: s.phoneSameAsWhatsapp,
    contact_city: s.city,
    contact_region: s.region,
    instagram_url: s.instagramUrl,
    facebook_url: s.facebookUrl,
    order_code_prefix: s.orderCodePrefix,
    unpaid_order_expiry_hours: s.unpaidOrderExpiryHours,
    return_window_days: s.returnWindowDays,
    delivery_fee: s.deliveryFee,
    free_delivery_above: s.freeDeliveryAbove,
    fragile_fee: s.fragileFee,
    oversized_fee: s.oversizedFee,
    free_weight_grams: s.freeWeightGrams,
    extra_weight_fee_per_kg: s.extraWeightFeePerKg,
    payment_mode: s.paymentMode,
    payment_gateway: s.paymentGateway,
    upi_id: s.upiId,
    upi_payee_name: s.upiPayeeName,
  }

  const normalizedCustomTheme = parseCustomTheme(s.themeCustom)

  // Write only the columns that actually changed (the whole form is validated above, but the UPDATE
  // carries just the touched fields). Falls back to every column if the current row can't be read.
  const { data: currentRow } = await supabase.from("store_settings").select("*").eq("id", true).maybeSingle<Record<string, unknown>>()
  const fullPayload = {
    ...basePayload,
    contact_pincode: s.pincode,
    theme_preset: s.themePreset,
    theme_custom: normalizedCustomTheme,
    // Don't send a null logo to a database that hasn't got the column yet (migration 0092 pending).
    // Same guard for migration 0106 (announcements list).
    ...(!currentRow || "announcements" in currentRow
      ? { announcements: s.announcements.map((x) => ({ id: x.id, text: x.text, pages: ANNOUNCEMENT_PAGE_IDS.filter((p) => x.pages.includes(p)), enabled: x.enabled })) }
      : {}),
    ...(s.logoUrl || !currentRow || "logo_url" in currentRow ? { logo_url: s.logoUrl } : {}),
    // Same guard for migration 0095 (favicon).
    ...(s.faviconUrl || !currentRow || "favicon_url" in currentRow ? { favicon_url: s.faviconUrl } : {}),
  }
  const patch = changedColumns(fullPayload, currentRow)
  if (currentRow && Object.keys(patch).length === 0) {
    updateTag(SETTINGS_TAG)
    return { ok: true }
  }
  const { data: saved, error } = await supabase.from("store_settings").update(patch).eq("id", true).select("id")

  if (error) {
    return fail("Could not save settings.")
  }

  if (!saved?.length) return fail("Settings row not found.")

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "settings.update",
    targetType: "settings",
    targetId: "store_settings",
    metadata: { shopName: s.shopName, paymentMode: s.paymentMode, paymentGateway: s.paymentGateway, upiId: s.upiId, deliveryFee: s.deliveryFee },
  })

  // A replaced or removed logo file is no longer referenced anywhere: delete it from storage (best effort).
  const staleBrandFiles: string[] = []
  for (const [column, next] of [["logo_url", s.logoUrl], ["favicon_url", s.faviconUrl]] as const) {
    const oldPath = brandLogoStoragePath(typeof currentRow?.[column] === "string" ? (currentRow[column] as string) : null)
    if (oldPath && column in patch && oldPath !== brandLogoStoragePath(next)) staleBrandFiles.push(oldPath)
  }
  await runInBackground(async () => {
    if (staleBrandFiles.length) await supabase.storage.from("product-images").remove(staleBrandFiles)
    await pruneOrphanBrandFiles(supabase, [s.logoUrl, s.faviconUrl])
  })

  // The name, contact details etc. appear on every page, so refresh the whole site.
  updateTag(SETTINGS_TAG)
  revalidatePath("/", "layout")
  // Generated image routes and manifest are cached on their own; `?v=` alone does not refresh them.
  for (const p of ["/icon", "/apple-icon", "/opengraph-image", "/icons/[size]", "/manifest.webmanifest"]) {
    revalidatePath(p, p.includes("[") ? "page" : undefined)
  }
  return { ok: true }
}

export async function createPromoCode(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = createPromoCodeSchema.safeParse(input)
  if (!parsed.success) {
    return fail("Please fix the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  }
  const p = parsed.data

  const supabase = await getServerSupabase()
  const { data: created, error } = await supabase
    .from("promo_codes")
    .insert({
      code: p.code,
      description: p.description,
      discount_type: p.discountType,
      discount_value: p.discountValue,
      min_order_amount: p.minOrderAmount,
      max_discount_amount: p.discountType === "percent" ? p.maxDiscountAmount : null,
      max_uses: p.maxUses,
      expires_at: p.expiresAt,
      is_public: p.isPublic,
      is_active: true,
    })
    .select("id, code")
    .maybeSingle<{ id: string; code: string }>()

  if (error) {
    if (error.code === "23505" || error.message.toLowerCase().includes("duplicate") || error.message.toLowerCase().includes("unique")) {
      return fail("That promo code already exists.", { code: ["A promo code with this code already exists"] })
    }
    return fail("Could not create promo code. Please try again.")
  }

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "promo_code.create",
    targetType: "promo_code",
    targetId: created?.id ?? p.code,
    metadata: {
      code: p.code,
      discountType: p.discountType,
      discountValue: p.discountValue,
      minOrderAmount: p.minOrderAmount,
    },
  })

  revalidatePath("/admin/settings")
  revalidatePath("/checkout")
  return { ok: true }
}

export async function updatePromoCode(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = updatePromoCodeSchema.safeParse(input)
  if (!parsed.success) {
    return fail("Please fix the highlighted fields.", z.flattenError(parsed.error).fieldErrors)
  }
  const p = parsed.data

  const supabase = await getServerSupabase()
  const { data: current } = await supabase
    .from("promo_codes")
    .select("id, code, used_count, expires_at")
    .eq("id", p.id)
    .maybeSingle<{ id: string; code: string; used_count: number; expires_at: string | null }>()
  if (!current) return fail("That promo code no longer exists.")

  // An expired code may keep its old date while other fields are edited; a NEW date must be today or later.
  if (p.expiresAt !== null && p.expiresAt !== current.expires_at && p.expiresAt < todayIST()) {
    return fail("Pick today or a future expiry date.", { expiresAt: ["Pick today or a future expiry date"] })
  }
  if (p.maxUses !== null && p.maxUses < current.used_count) {
    return fail("The usage limit is below the times this code was already used.", {
      maxUses: [`Already used ${current.used_count} times, so the limit must be at least ${current.used_count}`],
    })
  }

  const { data, error } = await supabase
    .from("promo_codes")
    .update({
      description: p.description,
      discount_type: p.discountType,
      discount_value: p.discountValue,
      min_order_amount: p.minOrderAmount,
      max_discount_amount: p.discountType === "percent" ? p.maxDiscountAmount : null,
      max_uses: p.maxUses,
      expires_at: p.expiresAt,
      is_public: p.isPublic,
      updated_at: new Date().toISOString(),
    })
    .eq("id", p.id)
    .select("id")
    .maybeSingle<{ id: string }>()
  if (error || !data) return fail("Could not update promo code. Please try again.")

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "promo_code.update",
    targetType: "promo_code",
    targetId: current.id,
    metadata: {
      code: current.code,
      discountType: p.discountType,
      discountValue: p.discountValue,
      minOrderAmount: p.minOrderAmount,
      expiresAt: p.expiresAt,
      isPublic: p.isPublic,
    },
  })

  revalidatePath("/admin/settings")
  revalidatePath("/checkout")
  return { ok: true }
}

/** Move a code's expiry (or remove it). Works on expired codes: that is how an offer is brought back. */
export async function extendPromoCode(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = extendPromoCodeSchema.safeParse(input)
  if (!parsed.success) {
    return fail("Pick today or a future date.", z.flattenError(parsed.error).fieldErrors)
  }
  const { id, expiresAt, enable } = parsed.data

  const supabase = await getServerSupabase()
  const { data: current } = await supabase
    .from("promo_codes")
    .select("id, code, expires_at")
    .eq("id", id)
    .maybeSingle<{ id: string; code: string; expires_at: string | null }>()
  if (!current) return fail("That promo code no longer exists.")

  const { data, error } = await supabase
    .from("promo_codes")
    .update({ expires_at: expiresAt, ...(enable ? { is_active: true } : {}), updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle<{ id: string }>()
  if (error || !data) return fail("Could not extend promo code. Please try again.")

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "promo_code.extend",
    targetType: "promo_code",
    targetId: current.id,
    metadata: { code: current.code, from: current.expires_at, to: expiresAt, enabled: enable },
  })

  revalidatePath("/admin/settings")
  revalidatePath("/checkout")
  return { ok: true }
}

export async function togglePromoCode(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = togglePromoCodeSchema.safeParse(input)
  if (!parsed.success) return fail("Invalid promo code request.")

  const supabase = await getServerSupabase()
  const { data, error } = await supabase
    .from("promo_codes")
    .update({ is_active: parsed.data.isActive, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.id)
    .select("id, code")
    .maybeSingle<{ id: string; code: string }>()

  if (error || !data) return fail("Could not update promo code status.")

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: parsed.data.isActive ? "promo_code.enable" : "promo_code.disable",
    targetType: "promo_code",
    targetId: data.id,
    metadata: { code: data.code, isActive: parsed.data.isActive },
  })

  revalidatePath("/admin/settings")
  revalidatePath("/checkout")
  return { ok: true }
}

export async function deletePromoCode(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)

  const parsed = deletePromoCodeSchema.safeParse(input)
  if (!parsed.success) return fail("Invalid promo code request.")

  const supabase = await getServerSupabase()
  const { data, error } = await supabase
    .from("promo_codes")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, code")
    .maybeSingle<{ id: string; code: string }>()

  if (error || !data) return fail("Could not delete promo code.")

  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "promo_code.delete",
    targetType: "promo_code",
    targetId: data.id,
    metadata: { code: data.code },
  })

  revalidatePath("/admin/settings")
  revalidatePath("/checkout")
  return { ok: true }
}
