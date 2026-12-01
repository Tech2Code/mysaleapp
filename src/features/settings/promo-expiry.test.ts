import { describe, expect, it } from "vitest"
import { daysUntil, expiryNote, extendPresets, promoLifecycle } from "./promo-expiry"

const base = { isActive: true, expiresAt: null as string | null, maxUses: null as number | null, usedCount: 0 }

describe("promoLifecycle", () => {
  it("is valid through the end of its expiry date, expired the day after", () => {
    expect(promoLifecycle({ ...base, expiresAt: "2026-12-01" }, "2026-12-01")).toBe("active")
    expect(promoLifecycle({ ...base, expiresAt: "2026-11-30" }, "2026-12-01")).toBe("expired")
  })
  it("disabled wins over expired, expired wins over limit reached", () => {
    expect(promoLifecycle({ ...base, isActive: false, expiresAt: "2026-01-01" }, "2026-12-01")).toBe("disabled")
    expect(promoLifecycle({ ...base, expiresAt: "2026-01-01", maxUses: 1, usedCount: 1 }, "2026-12-01")).toBe("expired")
    expect(promoLifecycle({ ...base, maxUses: 5, usedCount: 5 }, "2026-12-01")).toBe("limit")
    expect(promoLifecycle({ ...base, maxUses: 5, usedCount: 4 }, "2026-12-01")).toBe("active")
  })
})

describe("extendPresets", () => {
  it("counts from today once the code has expired", () => {
    const p = extendPresets("2026-12-01", "2026-11-01")
    expect(p.map((x) => x.date)).toEqual(["2026-12-08", "2026-12-31", "2027-03-01"])
  })
  it("counts from the current expiry while the code is still running", () => {
    expect(extendPresets("2026-12-01", "2026-12-10")[0].date).toBe("2026-12-17")
    expect(extendPresets("2026-12-01", "2026-12-01")[0].date).toBe("2026-12-08")
  })
  it("counts from today when there is no expiry yet", () => {
    expect(extendPresets("2026-12-01", null)[1].date).toBe("2026-12-31")
  })
})

describe("expiryNote", () => {
  it("describes how far the end date is", () => {
    expect(daysUntil("2026-12-10", "2026-12-01")).toBe(9)
    expect(expiryNote("2026-12-01", "2026-12-01")).toBe("Ends today")
    expect(expiryNote("2026-12-02", "2026-12-01")).toBe("Ends tomorrow")
    expect(expiryNote("2026-12-06", "2026-12-01")).toBe("Ends in 5 days")
    expect(expiryNote("2026-11-30", "2026-12-01")).toBe("Expired yesterday")
    expect(expiryNote("2026-11-28", "2026-12-01")).toBe("Expired 3 days ago")
  })
})
