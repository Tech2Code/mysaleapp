import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { DEFAULT_SETTINGS } from "@/features/settings/defaults"

// create_order falls back to these numbers when a settings column is null. The three fee columns are nullable, so the
// fallbacks in SQL and the defaults the storefront shows must be the same, or a null column would total differently.
const sql = readFileSync(join(process.cwd(), "supabase/migrations/0112_payee_upi_snapshot_gateway_guard.sql"), "utf8")
const fallback = (column: string) => Number(new RegExp(`coalesce\\(v_settings\\.${column}, (\\d+)\\)`).exec(sql)?.[1])

describe("create_order fallbacks match the storefront defaults", () => {
  it.each([
    ["fragile_fee", DEFAULT_SETTINGS.fragileFee],
    ["oversized_fee", DEFAULT_SETTINGS.oversizedFee],
    ["free_weight_grams", DEFAULT_SETTINGS.freeWeightGrams],
    ["extra_weight_fee_per_kg", DEFAULT_SETTINGS.extraWeightFeePerKg],
    ["delivery_fee", DEFAULT_SETTINGS.deliveryFee],
    ["free_delivery_above", DEFAULT_SETTINGS.freeDeliveryAbove],
  ])("%s", (column, expected) => {
    expect(fallback(column)).toBe(expected)
  })
})
