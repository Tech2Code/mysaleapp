import { describe, expect, it } from "vitest"
import { UPLOAD_GRACE_MS, parseRegistry, pickGarbage, type UploadEntry } from "./draft-uploads"

const NOW = 1_800_000_000_000
const id = (n: number) => `123e4567-e89b-12d3-a456-42661417400${n}`
const entry = (n: number, age: number): UploadEntry => ({
  path: `products/${id(n)}.webp`,
  url: `https://x.supabase.co/storage/v1/object/public/product-images/products/${id(n)}.webp`,
  at: NOW - age,
})
const OLD = UPLOAD_GRACE_MS + 1000

describe("pickGarbage", () => {
  it("deletes an old photo that no draft or form mentions (draft typed over / expired)", () => {
    const { garbage, keep } = pickGarbage([entry(1, OLD)], "", NOW)
    expect(garbage).toHaveLength(1)
    expect(keep).toHaveLength(0)
  })
  it("keeps a photo that a stored draft or the open form still uses", () => {
    const e = entry(1, OLD)
    expect(pickGarbage([e], `{"images":["${e.url}"]}`, NOW).garbage).toEqual([])
  })
  it("keeps a fresh upload (another tab may still be saving it)", () => {
    expect(pickGarbage([entry(1, 5000)], "", NOW).garbage).toEqual([])
  })
  it("skips the grace wait only for photos of the draft being discarded", () => {
    const { garbage, keep } = pickGarbage([entry(1, 5000), entry(2, 5000)], "", NOW, [entry(1, 0).path])
    expect(garbage.map((g) => g.path)).toEqual([entry(1, 0).path])
    expect(keep.map((k) => k.path)).toEqual([entry(2, 0).path])
  })
  it("a discarded photo still held by the form is kept", () => {
    const e = entry(1, 5000)
    expect(pickGarbage([e], e.path, NOW, [e.path]).garbage).toEqual([])
  })
})

describe("parseRegistry", () => {
  it("accepts valid entries and rejects anything else (so a bad value can never name another file)", () => {
    const good = entry(1, 0)
    const raw = JSON.stringify([good, { path: "../secret.webp", url: "u", at: 1 }, { path: "products/x.webp", url: "u", at: 1 }, null, 5, { path: good.path }])
    expect(parseRegistry(raw)).toEqual([good])
    expect(parseRegistry("{bad")).toEqual([])
    expect(parseRegistry('{"a":1}')).toEqual([])
    expect(parseRegistry(null)).toEqual([])
  })
})
