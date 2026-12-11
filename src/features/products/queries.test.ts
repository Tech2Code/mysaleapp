import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase, has, type Call, type Result } from "../../../test/fake-supabase"

const mocks = vi.hoisted(() => ({ getPublicSupabase: vi.fn() }))
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }))
vi.mock("@/lib/supabase/public", () => ({ getPublicSupabase: mocks.getPublicSupabase }))

import { getProductBySlug, getProductsByIds, getRelatedProducts } from "./queries"
import type { Product } from "./types"

const row = (id: string, category_id: string | null) => ({ id, name: `P ${id}`, slug: id, description: "", price: 100, images: [], stock: 3, category_id, variants: [], category: null })
const product = { id: "me", categoryId: "cat-1" } as Product

function use(handler: (call: Call) => Result) {
  const fake = fakeSupabase(handler)
  mocks.getPublicSupabase.mockReturnValue(fake.client)
  return fake
}
beforeEach(() => vi.clearAllMocks())

describe("product page reads are narrow queries, not the whole catalogue", () => {
  it("getProductBySlug asks for one active product by slug", async () => {
    const fake = use(() => ({ data: row("a", "cat-1") }))
    expect((await getProductBySlug("a"))?.id).toBe("a")
    const call = fake.calls[0]!
    expect(has(call, "eq", "slug", "a")).toBe(true)
    expect(has(call, "eq", "is_active", true)).toBe(true)
  })

  it("getProductBySlug returns null for an unknown slug", async () => {
    use(() => ({ data: null }))
    expect(await getProductBySlug("nope")).toBeNull()
  })

  it("related: same category first, then fills up from other categories (including products with no category)", async () => {
    const fake = use((call) => (has(call, "eq", "category_id", "cat-1") ? { data: [row("s1", "cat-1")] } : { data: [row("o1", null), row("o2", "cat-2")] }))
    const out = await getRelatedProducts(product, 3)
    expect(out.map((p) => p.id)).toEqual(["s1", "o1", "o2"])
    expect(fake.calls).toHaveLength(2)
    const others = fake.calls[1]!
    expect(has(others, "limit", 2)).toBe(true)
    expect(has(others, "or", "category_id.is.null,category_id.neq.cat-1")).toBe(true)
    for (const c of fake.calls) {
      expect(has(c, "neq", "id", "me")).toBe(true)
      expect(has(c, "gt", "stock", 0)).toBe(true)
    }
  })

  it("related: a full same-category page needs no second query", async () => {
    const fake = use(() => ({ data: [row("a", "cat-1"), row("b", "cat-1")] }))
    expect(await getRelatedProducts(product, 2)).toHaveLength(2)
    expect(fake.calls).toHaveLength(1)
  })

  it("getProductsByIds asks only for those ids", async () => {
    const fake = use(() => ({ data: [row("a", null)] }))
    await getProductsByIds(["a"])
    expect(has(fake.calls[0]!, "in", "id", ["a"])).toBe(true)
  })
})
