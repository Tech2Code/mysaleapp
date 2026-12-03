import { describe, expect, it } from "vitest"
import { matchesAllTokens, searchTokens, tokenOrFilter } from "./search-tokens"

describe("multi-word search tokens", () => {
  it("splits on any whitespace, lower-cases and de-duplicates", () => {
    expect(searchTokens("  Red   SAREE\tred ")).toEqual(["red", "saree"])
    expect(searchTokens("")).toEqual([])
  })

  it("caps the number of words so a long paste cannot build a huge filter", () => {
    expect(searchTokens("a b c d e f g h")).toHaveLength(6)
  })

  it("matches when every word is present, in any order", () => {
    const text = "Red Cotton Saree - Kalakriti"
    expect(matchesAllTokens(text, searchTokens("red saree"))).toBe(true)
    expect(matchesAllTokens(text, searchTokens("saree red"))).toBe(true)
    expect(matchesAllTokens(text, searchTokens("red silk"))).toBe(false)
  })

  it("drops back to a wider match when a word is removed (the 'back to one word' case)", () => {
    const text = "Red Cotton Saree"
    expect(matchesAllTokens(text, searchTokens("red silk"))).toBe(false)
    expect(matchesAllTokens(text, searchTokens("red"))).toBe(true)
  })

  it("matches everything for an empty query", () => {
    expect(matchesAllTokens("anything", [])).toBe(true)
  })

  it("builds one OR group per word across the columns", () => {
    expect(tokenOrFilter("red", ["name", "slug"])).toBe("name.ilike.%red%,slug.ilike.%red%")
  })
})
