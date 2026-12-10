import { describe, expect, it } from "vitest"
import { fetchAllPages } from "./paginate-all"

const serve = (total: number) => async (from: number, to: number) => ({
  data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => from + i),
  error: null,
})

describe("fetchAllPages", () => {
  it("returns every row past one page, in order", async () => {
    const rows = await fetchAllPages(serve(2500), 1000)
    expect(rows).toHaveLength(2500)
    expect(rows[0]).toBe(0)
    expect(rows[2499]).toBe(2499)
  })
  it("a full last page triggers one more call that returns nothing", async () => {
    let calls = 0
    const base = serve(1000)
    const rows = await fetchAllPages(async (f, t) => { calls++; return base(f, t) }, 1000)
    expect(rows).toHaveLength(1000)
    expect(calls).toBe(2)
  })
  it("throws the database error", async () => {
    await expect(
      fetchAllPages(async (from) => (from === 0 ? { data: Array(10).fill(1), error: null } : { data: null, error: { message: "boom" } }), 10)
    ).rejects.toThrow("boom")
  })
  it("empty first page is an empty list", async () => {
    expect(await fetchAllPages(serve(0), 1000)).toEqual([])
  })
  it("throws instead of silently truncating past the page guard", async () => {
    await expect(fetchAllPages(async () => ({ data: [1], error: null }), 1)).rejects.toThrow("refusing")
  })
})
