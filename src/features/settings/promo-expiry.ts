import { addDays } from "@/lib/validation/dates"

/**
 * Promo code validity rules shared by the admin list, the Extend dialog and the checkout offers.
 * All dates are India calendar days (`YYYY-MM-DD`) and a code is valid THROUGH the end of its expiry date
 * (the SQL rule is `expires_at < today` = expired). Callers pass `today`, nothing here reads the clock.
 */

export type PromoLifecycle = "disabled" | "expired" | "limit" | "active"

export function promoLifecycle(
  promo: { isActive: boolean; expiresAt: string | null; maxUses: number | null; usedCount: number },
  today: string
): PromoLifecycle {
  if (!promo.isActive) return "disabled"
  if (promo.expiresAt && promo.expiresAt < today) return "expired"
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) return "limit"
  return "active"
}

/** Whole days from `today` to `expiresAt`: 0 = last day, negative = already expired. */
export function daysUntil(expiresAt: string, today: string): number {
  return Math.round((Date.parse(`${expiresAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

export type ExtendPreset = { key: string; label: string; date: string }

/**
 * Quick "extend by" choices. They count from the current expiry while the code is still running (so a code that
 * ends on the 10th and gets "+7 days" ends on the 17th), and from today once it has expired.
 */
export function extendPresets(today: string, currentExpiry: string | null): ExtendPreset[] {
  const base = currentExpiry && currentExpiry >= today ? currentExpiry : today
  return [
    { key: "7d", label: "+7 days", date: addDays(base, 7) },
    { key: "30d", label: "+30 days", date: addDays(base, 30) },
    { key: "90d", label: "+90 days", date: addDays(base, 90) },
  ]
}

/** Short status line for an expiry date, e.g. "Expired 3 days ago", "Ends today", "Ends in 5 days". */
export function expiryNote(expiresAt: string, today: string): string {
  const d = daysUntil(expiresAt, today)
  if (d < -1) return `Expired ${-d} days ago`
  if (d === -1) return "Expired yesterday"
  if (d === 0) return "Ends today"
  if (d === 1) return "Ends tomorrow"
  return `Ends in ${d} days`
}
