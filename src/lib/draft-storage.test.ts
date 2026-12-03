import { describe, expect, it } from "vitest"
import {
  DRAFT_MAX_BYTES,
  DRAFT_TTL_MS,
  changedFields,
  cleanImageUrls,
  draftKey,
  parseDraft,
  pickRestorable,
  resumeDrafts,
  sameValues,
  serializeDraft,
  suspendDrafts,
  writeStoredDraft,
} from "./draft-storage"

const NOW = 1_800_000_000_000

describe("draft key", () => {
  it("is scoped by admin and form", () => {
    expect(draftKey("a1", "product:new")).toBe("kk-draft:v1:a1:product:new")
    expect(draftKey("a1", "product:new")).not.toBe(draftKey("a2", "product:new"))
  })
})

describe("parseDraft", () => {
  const good = serializeDraft({ name: "Vase" }, { slugTouched: true }, NOW)

  it("round-trips a fresh draft", () => {
    expect(parseDraft(good, NOW + 1000)).toMatchObject({ savedAt: NOW, values: { name: "Vase" }, extras: { slugTouched: true } })
  })
  it("rejects expired, future, wrong-version, corrupt and oversized drafts", () => {
    expect(parseDraft(good, NOW + DRAFT_TTL_MS + 1)).toBeNull()
    expect(parseDraft(good, NOW - 10 * 60_000)).toBeNull()
    expect(parseDraft(good.replace('"v":1', '"v":99'), NOW)).toBeNull()
    expect(parseDraft("{nope", NOW)).toBeNull()
    expect(parseDraft('{"v":1,"savedAt":1,"values":[]}', NOW)).toBeNull()
    expect(parseDraft(null, NOW)).toBeNull()
    expect(parseDraft("x".repeat(DRAFT_MAX_BYTES + 1), NOW)).toBeNull()
  })
})

describe("pickRestorable", () => {
  const baseline = { name: "", price: 0, images: [] as string[], stock: 10, categoryId: "" }
  it("keeps allowed keys with matching types only", () => {
    const out = pickRestorable(baseline, { name: "Vase", price: { bad: true }, images: ["a"], stock: 3, extra: 1 }, ["name", "price", "images"])
    expect(out).toEqual({ name: "Vase", images: ["a"] })
  })
  it("never restores keys outside the allow-list (e.g. stock on edit)", () => {
    expect(pickRestorable(baseline, { stock: 99 }, ["name"])).toEqual({})
  })
})

describe("cleanImageUrls", () => {
  it("keeps https strings up to the max", () => {
    expect(cleanImageUrls(["https://a", "http://b", 3, "https://c"], 1)).toEqual(["https://a"])
    expect(cleanImageUrls("nope", 8)).toEqual([])
  })
})

describe("typed form values vs saved numbers", () => {
  it("restores a typed price string over a saved number (regression: price was silently dropped)", () => {
    const baseline = { price: 499, weightGrams: 0, stock: 10 }
    expect(pickRestorable(baseline, { price: "599", weightGrams: "250", stock: "7" }, ["price", "weightGrams", "stock"])).toEqual({
      price: "599",
      weightGrams: "250",
      stock: "7",
    })
  })
  it("still rejects a non-scalar where a number belongs", () => {
    expect(pickRestorable({ price: 499 }, { price: { a: 1 } }, ["price"])).toEqual({})
  })
  it("sameValues treats 599 and \"599\" as equal", () => {
    expect(sameValues({ p: 599 }, { p: "599" })).toBe(true)
    expect(sameValues({ p: 599 }, { p: "600" })).toBe(false)
  })
})

describe("changedFields", () => {
  it("keeps only keys that differ from the baseline, so a draft never reverts untouched fields", () => {
    const base = { name: "Vase", price: 499, images: ["a"] }
    const now = { name: "Vase 2", price: "499", images: ["a"] }
    expect(changedFields(base, now, ["name", "price", "images"])).toEqual({ name: "Vase 2" })
  })
  it("is empty when nothing changed", () => {
    expect(changedFields({ a: 1 }, { a: "1" }, ["a"])).toEqual({})
  })
})

describe("suspendDrafts (sign-out)", () => {
  const store = new Map<string, string>()
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    get length() { return store.size },
    key: (i: number) => [...store.keys()][i] ?? null,
  }
  it("wipes drafts and blocks later writes until a new session resumes", () => {
    ;(globalThis as { window?: unknown }).window = { localStorage: fake }
    try {
      expect(writeStoredDraft("kk-draft:v1:a:x", "{}")).toBe(true)
      suspendDrafts()
      expect(store.size).toBe(0)
      expect(writeStoredDraft("kk-draft:v1:a:x", "{}")).toBe(false) // a form unmounting after sign-out
      resumeDrafts()
      expect(writeStoredDraft("kk-draft:v1:b:x", "{}")).toBe(true)
    } finally {
      resumeDrafts()
      delete (globalThis as { window?: unknown }).window
    }
  })
})
