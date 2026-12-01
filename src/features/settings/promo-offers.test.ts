import { describe, expect, it } from "vitest"
import { computePromoDiscount } from "@/features/orders/pricing"
import { offerHeadline, offerMinimum, offerValidity, rankOffers } from "./promo-offers"
import type { PublicPromoOffer } from "./types"

const offer = (o: Partial<PublicPromoOffer>): PublicPromoOffer => ({
  code: "X",
  description: null,
  discountType: "percent",
  discountValue: 10,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  expiresAt: null,
  ...o,
})

describe("rankOffers", () => {
  const welcome = offer({ code: "WELCOME10", discountValue: 10, minOrderAmount: 499, maxDiscountAmount: 200 })
  const flat = offer({ code: "FLAT150", discountType: "flat", discountValue: 150, minOrderAmount: 999 })
  const big = offer({ code: "BIG20", discountValue: 20, minOrderAmount: 2000 })

  it("puts eligible offers first by saving, then the closest locked ones", () => {
    const r = rankOffers([big, welcome, flat], 1000)
    expect(r.map((x) => x.offer.code)).toEqual(["FLAT150", "WELCOME10", "BIG20"])
    expect(r.map((x) => x.eligible)).toEqual([true, true, false])
    expect(r[0].best).toBe(true)
    expect(r[1].best).toBe(false)
  })
  it("uses the same discount the checkout applies", () => {
    const [first] = rankOffers([welcome], 1500)
    expect(first.saving).toBe(computePromoDiscount(welcome, 1500))
    expect(first.saving).toBe(150)
  })
  it("reports how much more a locked offer needs", () => {
    const [locked] = rankOffers([big], 1500)
    expect(locked.eligible).toBe(false)
    expect(locked.saving).toBe(0)
    expect(locked.shortfall).toBe(500)
  })
  it("does not crown a best offer when there is no choice", () => {
    expect(rankOffers([welcome], 1500)[0].best).toBe(false)
    expect(rankOffers([welcome, flat], 1000).filter((x) => x.best)).toHaveLength(1)
  })
  it("treats a no-minimum code on an empty cart as locked (needs at least ₹2)", () => {
    const [r] = rankOffers([offer({ code: "ANY" })], 0)
    expect(r.eligible).toBe(false)
    expect(r.shortfall).toBe(2)
  })
})

describe("offer wording", () => {
  it("words the discount, minimum and validity", () => {
    expect(offerHeadline(offer({ discountValue: 10, maxDiscountAmount: 200 }))).toEqual({ title: "10% off", cap: "up to ₹200" })
    expect(offerHeadline(offer({ discountType: "flat", discountValue: 150 })).cap).toBeNull()
    expect(offerMinimum(offer({ minOrderAmount: 0 }))).toBe("No minimum order")
    expect(offerMinimum(offer({ minOrderAmount: 999 }))).toBe("On orders of ₹999 or more")
    expect(offerValidity(offer({ expiresAt: null }), "2026-12-01")).toBeNull()
    expect(offerValidity(offer({ expiresAt: "2026-12-01" }), "2026-12-01")).toBe("Ends today")
    expect(offerValidity(offer({ expiresAt: "2026-12-05" }), "2026-12-01")).toBe("Ends in 4 days")
    expect(offerValidity(offer({ expiresAt: "2026-12-31" }), "2026-12-01")).toBe("Valid till 31 Dec 2026")
  })
})
