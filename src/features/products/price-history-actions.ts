"use server"

import { z } from "zod"
import { fail, type ActionResult } from "@/lib/action-result"
import { limited, RATE_LIMIT_MESSAGE } from "@/features/security/rate-limit"
import { getServerSupabase } from "@/lib/supabase/server"

const inputSchema = z.object({ productId: z.uuid(), variantId: z.string().trim().max(80).optional() })

export type PublicPricePoint = { at: string; price: number }

/** Selling price over the last 90 days for the product page chart (migration 0110: price only, never MRP). */
export async function getPublicPriceHistory(input: unknown): Promise<ActionResult<PublicPricePoint[]>> {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return fail("Could not load the price history.")
  if (await limited("live-products")) return fail(RATE_LIMIT_MESSAGE)
  const supabase = await getServerSupabase()
  const { data, error } = await supabase.rpc("get_product_price_history", {
    p_product_id: parsed.data.productId,
    p_variant_id: parsed.data.variantId || null,
    p_days: 90,
  })
  if (error) return fail("Could not load the price history.")
  return { ok: true, data: (data ?? []).map((r: { changed_at: string; price: number | string }) => ({ at: r.changed_at, price: Number(r.price) })) }
}
