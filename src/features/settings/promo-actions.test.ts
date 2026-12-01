import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase, type Call } from "../../../test/fake-supabase"

const mocks = vi.hoisted(() => ({ getServerSupabase: vi.fn(), assertAdmin: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: mocks.getServerSupabase }))
vi.mock("@/features/auth/guards", () => ({ assertAdmin: mocks.assertAdmin }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }))

import { createPromoCodeSchema, extendPromoCodeSchema, updatePromoCodeSchema } from "./schema"
import { extendPromoCode, updatePromoCode } from "./actions"

const ID = "11111111-1111-4111-8111-111111111111"
const PAST = "2000-01-01"
const FUTURE = "2099-01-01"

const edit = (o: Record<string, unknown> = {}) => ({
  id: ID,
  description: "",
  discountType: "percent",
  discountValue: 10,
  minOrderAmount: 499,
  maxDiscountAmount: 200,
  maxUses: null,
  expiresAt: FUTURE,
  isPublic: true,
  ...o,
})

function setup(current: { used_count?: number; expires_at?: string | null } = {}) {
  const row = { id: ID, code: "WELCOME10", used_count: 3, expires_at: FUTURE, ...current }
  const fake = fakeSupabase((call: Call) => {
    if (call.name !== "promo_codes") return { data: null }
    if (call.ops.some(([m]) => m === "update")) return { data: { id: ID } }
    return { data: row }
  })
  mocks.getServerSupabase.mockResolvedValue(fake.client)
  const updates = () => fake.calls.filter((c) => c.name === "promo_codes" && c.ops.some(([m]) => m === "update"))
  return { fake, updates }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.assertAdmin.mockResolvedValue({ ok: true, user: { id: "admin" } })
})

describe("promo schemas", () => {
  it("create refuses a past expiry, edit accepts one (so an expired code's other fields can still be edited)", () => {
    const base = { code: "WELCOME10", ...edit({ id: undefined }) }
    expect(createPromoCodeSchema.safeParse({ ...base, expiresAt: PAST }).success).toBe(false)
    expect(updatePromoCodeSchema.safeParse(edit({ expiresAt: PAST })).success).toBe(true)
  })
  it("isPublic defaults to private", () => {
    const { isPublic: _omit, ...rest } = edit()
    void _omit
    const parsed = updatePromoCodeSchema.safeParse(rest)
    expect(parsed.success && parsed.data.isPublic).toBe(false)
  })
  it("extend needs today or later, or null for no expiry", () => {
    expect(extendPromoCodeSchema.safeParse({ id: ID, expiresAt: PAST }).success).toBe(false)
    expect(extendPromoCodeSchema.safeParse({ id: ID, expiresAt: FUTURE }).success).toBe(true)
    const never = extendPromoCodeSchema.safeParse({ id: ID, expiresAt: null })
    expect(never.success && never.data).toMatchObject({ expiresAt: null, enable: false })
    expect(extendPromoCodeSchema.safeParse({ id: ID, expiresAt: "" }).success).toBe(true)
  })
})

describe("updatePromoCode", () => {
  it("refuses a NEW expiry in the past and never writes", async () => {
    const { updates } = setup({ expires_at: FUTURE })
    const r = await updatePromoCode(edit({ expiresAt: PAST }))
    expect(r).toMatchObject({ ok: false })
    expect(updates()).toHaveLength(0)
  })
  it("lets an expired code keep its old date while other fields change", async () => {
    const { updates } = setup({ expires_at: PAST })
    const r = await updatePromoCode(edit({ expiresAt: PAST, description: "Back soon" }))
    expect(r).toMatchObject({ ok: true })
    expect(updates()).toHaveLength(1)
  })
  it("refuses a usage limit below what was already used", async () => {
    const { updates } = setup({ used_count: 12 })
    const r = await updatePromoCode(edit({ maxUses: 10 }))
    expect(r).toMatchObject({ ok: false, fieldErrors: { maxUses: [expect.stringContaining("12")] } })
    expect(updates()).toHaveLength(0)
  })
  it("clears the discount cap when a code becomes a flat discount, and saves the public flag", async () => {
    const { updates } = setup()
    const r = await updatePromoCode(edit({ discountType: "flat", discountValue: 100, minOrderAmount: 500, maxDiscountAmount: 200, isPublic: false }))
    expect(r).toMatchObject({ ok: true })
    const payload = updates()[0].ops.find(([m]) => m === "update")?.[1][0] as Record<string, unknown>
    expect(payload).toMatchObject({ discount_type: "flat", max_discount_amount: null, is_public: false })
  })
  it("says so when the code was deleted meanwhile", async () => {
    mocks.getServerSupabase.mockResolvedValue(fakeSupabase(() => ({ data: null })).client)
    expect(await updatePromoCode(edit())).toMatchObject({ ok: false })
  })
  it("needs an admin", async () => {
    mocks.assertAdmin.mockResolvedValue({ ok: false, error: "Not allowed" })
    const { updates } = setup()
    expect(await updatePromoCode(edit())).toMatchObject({ ok: false })
    expect(updates()).toHaveLength(0)
  })
})

describe("extendPromoCode", () => {
  it("moves an expired code's date forward and can switch it back on", async () => {
    const { updates } = setup({ expires_at: PAST })
    const r = await extendPromoCode({ id: ID, expiresAt: FUTURE, enable: true })
    expect(r).toMatchObject({ ok: true })
    const payload = updates()[0].ops.find(([m]) => m === "update")?.[1][0] as Record<string, unknown>
    expect(payload).toMatchObject({ expires_at: FUTURE, is_active: true })
  })
  it("leaves is_active alone unless asked, and null removes the expiry", async () => {
    const { updates } = setup()
    await extendPromoCode({ id: ID, expiresAt: null })
    const payload = updates()[0].ops.find(([m]) => m === "update")?.[1][0] as Record<string, unknown>
    expect(payload.expires_at).toBeNull()
    expect("is_active" in payload).toBe(false)
  })
  it("refuses a past date", async () => {
    const { updates } = setup()
    expect(await extendPromoCode({ id: ID, expiresAt: PAST })).toMatchObject({ ok: false })
    expect(updates()).toHaveLength(0)
  })
})
