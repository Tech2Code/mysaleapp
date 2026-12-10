import { describe, expect, it } from "vitest"
import { isAreaAlreadyResolved } from "./pincode-lookup-rules"

const saved = { pin: "560001", city: "Bengaluru", state: "Karnataka" }

describe("isAreaAlreadyResolved (no repeat pincode lookup on refresh)", () => {
  it("skips the lookup for a saved pincode that already has city and state", () => {
    expect(isAreaAlreadyResolved("560001", saved)).toBe(true)
  })
  it("looks up a new or changed pincode", () => {
    expect(isAreaAlreadyResolved("110001", saved)).toBe(false)
  })
  it("still looks up when the saved address is missing city or state", () => {
    expect(isAreaAlreadyResolved("560001", { ...saved, city: "" })).toBe(false)
    expect(isAreaAlreadyResolved("560001", { ...saved, state: "" })).toBe(false)
    expect(isAreaAlreadyResolved("560001", { ...saved, city: "  " })).toBe(false)
  })
})
