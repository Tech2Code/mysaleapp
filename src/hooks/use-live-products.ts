"use client"

import { useEffect, useState } from "react"
import { getLiveProducts } from "@/features/products/live-actions"
import type { LiveProduct, ProductCardData } from "@/features/products/types"

export type LiveProductsStatus = "loading" | "ready" | "error"
export type LiveProducts = { live: LiveProduct[]; cards: ProductCardData[]; status: LiveProductsStatus }

type Answer = { key: string; live: LiveProduct[]; cards: ProductCardData[]; status: "ready" | "error" }

const NONE: LiveProduct[] = []
const NO_CARDS: ProductCardData[] = []
const RETRY_MS = [1500, 4000, 9000]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_IDS = 200 // same cap as getLiveProducts

/**
 * Live data for the saved products (cart lines, wishlist ids) fetched from the server by id, so no page has to
 * carry the whole catalogue. `status` is "loading" until the answer for the CURRENT ids arrived (the previous answer
 * is kept meanwhile), "error" after the retries failed. `refreshKey` re-fetches when it changes (e.g. the drawer opens).
 */
export function useLiveProducts(ids: readonly string[], refreshKey?: unknown): LiveProducts {
  // a stale or hand-edited saved id must not make the whole answer fail: drop what the server would reject
  const key = [...new Set(ids)].filter((id) => UUID.test(id)).sort().slice(0, MAX_IDS).join(",")
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    if (!key) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = async (attempt: number) => {
      const res = await getLiveProducts(key.split(",")).catch(() => null)
      if (cancelled) return
      if (res?.ok) {
        setAnswer({ key, live: res.data.live, cards: res.data.cards, status: "ready" })
      } else if (res === null && attempt < RETRY_MS.length) {
        // only a thrown (network) error is worth retrying; a refusal would be refused again
        timer = setTimeout(() => void run(attempt + 1), RETRY_MS[attempt])
      } else {
        setAnswer((prev) => ({ key, live: prev?.live ?? NONE, cards: prev?.cards ?? NO_CARDS, status: "error" }))
      }
    }
    void run(0)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [key, refreshKey])

  if (!key) return { live: NONE, cards: NO_CARDS, status: "ready" }
  if (!answer) return { live: NONE, cards: NO_CARDS, status: "loading" }
  return { live: answer.live, cards: answer.cards, status: answer.key === key ? answer.status : "loading" }
}
