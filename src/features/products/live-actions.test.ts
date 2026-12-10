import { beforeEach, describe, expect, it, vi } from "vitest"
import { placeholderProduct } from "./placeholders"
import type { Product } from "./types"

const mocks = vi.hoisted(() => ({ getActiveProducts: vi.fn(), limited: vi.fn() }))
vi.mock("./queries", () => ({ getActiveProducts: mocks.getActiveProducts }))
vi.mock("@/features/security/rate-limit", () => ({ limited: mocks.limited, RATE_LIMIT_MESSAGE: "Too many attempts." }))

import { getLiveProducts } from "./live-actions"

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const product = (n: number, over: Partial<Product> = {}): Product => ({ ...placeholderProduct(n), id: U(n), slug: `p-${n}`, ...over })

beforeEach(() => {
  mocks.getActiveProducts.mockReset()
  mocks.limited.mockReset()
  mocks.limited.mockResolvedValue(false)
  mocks.getActiveProducts.mockResolvedValue([product(1), product(2), product(3)])
})

describe("getLiveProducts", () => {
  it("refuses without reading the catalogue when the caller is rate limited", async () => {
    mocks.limited.mockResolvedValue(true)
    const res = await getLiveProducts([U(1)])
    expect(res.ok).toBe(false)
    expect(mocks.limited).toHaveBeenCalledWith("live-products")
    expect(mocks.getActiveProducts).not.toHaveBeenCalled()
  })
  it("returns only the requested products, in the cart's slim shape (first photo only)", async () => {
    const res = await getLiveProducts([U(2), U(1)])
    if (!res.ok) throw new Error("expected ok")
    expect(res.data.live.map((p) => p.id).sort()).toEqual([U(1), U(2)])
    expect(res.data.live.every((p) => p.images.length <= 1)).toBe(true)
    expect(res.data.cards.map((c) => c.id).sort()).toEqual([U(1), U(2)])
  })
  it("leaves out ids that are not in the active catalogue (deleted or hidden products)", async () => {
    const res = await getLiveProducts([U(1), U(99)])
    if (!res.ok) throw new Error("expected ok")
    expect(res.data.live.map((p) => p.id)).toEqual([U(1)])
  })
  it("returns a duplicated id once", async () => {
    const res = await getLiveProducts([U(1), U(1), U(1)])
    if (!res.ok) throw new Error("expected ok")
    expect(res.data.live).toHaveLength(1)
  })
  it("an empty list is fine and reads nothing", async () => {
    const res = await getLiveProducts([])
    expect(res).toEqual({ ok: true, data: { live: [], cards: [] } })
    expect(mocks.getActiveProducts).not.toHaveBeenCalled()
  })
  it.each([
    ["not an array", "nope"],
    ["a non-uuid id", ["x"]],
    ["too many ids", Array.from({ length: 201 }, (_, i) => U(i + 1))],
  ])("rejects %s", async (_n, input) => {
    const res = await getLiveProducts(input)
    expect(res.ok).toBe(false)
    expect(mocks.getActiveProducts).not.toHaveBeenCalled()
  })
  it("keeps variants so the cart can price and stock-check a chosen variant", async () => {
    const variants = [{ id: "v1", label: "Red", price: 120, stock: 3, sku: null }] as unknown as Product["variants"]
    mocks.getActiveProducts.mockResolvedValue([product(1, { variants })])
    const res = await getLiveProducts([U(1)])
    if (!res.ok) throw new Error("expected ok")
    expect(res.data.live[0].variants).toEqual(variants)
  })
})
