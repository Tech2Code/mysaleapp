import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase } from "../../../test/fake-supabase"

const mocks = vi.hoisted(() => ({ getServerSupabase: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: mocks.getServerSupabase }))
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }))
vi.mock("@/features/security/rate-limit", () => ({ RATE_LIMIT_MESSAGE: "slow down", limited: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }))

import { listPublicPromoOffers } from "./actions"

beforeEach(() => vi.clearAllMocks())

describe("listPublicPromoOffers", () => {
  it("maps the RPC rows and drops malformed ones", async () => {
    const fake = fakeSupabase((call) =>
      call.name === "list_public_promo_codes"
        ? {
            data: [
              { code: "WELCOME10", description: "10% off", discountType: "percent", discountValue: "10", minOrderAmount: "499.00", maxDiscountAmount: "200", expiresAt: "2099-01-01" },
              { code: "FLAT50", description: null, discountType: "flat", discountValue: 50, minOrderAmount: 0, maxDiscountAmount: null, expiresAt: null },
              { code: "BAD", discountType: "weird", discountValue: 5 },
              { discountType: "flat", discountValue: 5 },
            ],
          }
        : { data: null }
    )
    mocks.getServerSupabase.mockResolvedValue(fake.client)
    const { offers, today } = await listPublicPromoOffers()
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(offers).toEqual([
      { code: "WELCOME10", description: "10% off", discountType: "percent", discountValue: 10, minOrderAmount: 499, maxDiscountAmount: 200, expiresAt: "2099-01-01" },
      { code: "FLAT50", description: null, discountType: "flat", discountValue: 50, minOrderAmount: 0, maxDiscountAmount: null, expiresAt: null },
    ])
    expect(fake.calls.map((c) => c.name)).toEqual(["list_public_promo_codes"])
  })

  it("returns no offers (instead of failing checkout) when the RPC errors", async () => {
    mocks.getServerSupabase.mockResolvedValue(fakeSupabase(() => ({ data: null, error: { message: "function does not exist" } })).client)
    expect((await listPublicPromoOffers()).offers).toEqual([])
  })
})
