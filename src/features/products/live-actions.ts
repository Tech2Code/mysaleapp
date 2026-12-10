"use server"

import { z } from "zod"
import { fail, type ActionResult } from "@/lib/action-result"
import { limited, RATE_LIMIT_MESSAGE } from "@/features/security/rate-limit"
import { getActiveProducts } from "./queries"
import { toCardData, toLiveProduct, type LiveProduct, type ProductCardData } from "./types"

const idsSchema = z.array(z.uuid()).max(200)

/**
 * Live data (price, stock, name, first photo) for just the products a visitor has in their cart or wishlist.
 * The browser sends the saved ids; we answer from the cached catalogue, so the cart no longer needs the whole
 * catalogue shipped inside every page. Ids that are not on sale any more are simply left out.
 */
export async function getLiveProducts(ids: unknown): Promise<ActionResult<{ live: LiveProduct[]; cards: ProductCardData[] }>> {
  const parsed = idsSchema.safeParse(ids)
  if (!parsed.success) return fail("Could not check your saved items.")
  const wanted = new Set(parsed.data)
  if (wanted.size === 0) return { ok: true, data: { live: [], cards: [] } }
  // public and unauthenticated: a generous per-caller cap (scope in migration 0098), checked only when there is work to do
  if (await limited("live-products")) return fail(RATE_LIMIT_MESSAGE)
  const found = (await getActiveProducts()).filter((p) => wanted.has(p.id))
  return { ok: true, data: { live: found.map(toLiveProduct), cards: found.map(toCardData) } }
}
