import { describe, expect, it } from "vitest"
import { rankByPopularity } from "./rank-categories"

describe("rankByPopularity", () => {
  it("sorts by popularity desc and keeps admin order on ties", () => {
    const list = [{ n: "a", popularity: 1 }, { n: "b", popularity: 5 }, { n: "c", popularity: 1 }, { n: "d" }]
    expect(rankByPopularity(list).map((c) => c.n)).toEqual(["b", "a", "c", "d"])
  })
  it("does not mutate its input", () => {
    const list = [{ popularity: 1 }, { popularity: 2 }]
    rankByPopularity(list)
    expect(list[0].popularity).toBe(1)
  })
})
