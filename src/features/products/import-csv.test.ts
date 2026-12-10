import { describe, expect, it } from "vitest"
import { LIMITS } from "@/lib/validation"
import {
  IMPORT_TEMPLATE_CSV,
  buildSeoDescription,
  buildSeoTitle,
  csvToRecords,
  parseCsv,
  recordToInput,
  slugify,
  uniqueSlug,
} from "./import-csv"
import { productSchema } from "./schema"

const categories = [{ id: "7f0d3c9e-5b1a-4c3e-8a21-0d5e7a9b1c2d", name: "Cookware", slug: "cookware" }]
const ctx = () => ({ categories, shopName: "BixiBay", takenSlugs: new Set<string>() })

describe("parseCsv", () => {
  it("handles quotes, commas, escaped quotes, CRLF, BOM and blank lines", () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n"multi\nline",z\n')
    expect(rows).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["multi\nline", "z"]])
  })
})

describe("csvToRecords", () => {
  it("reports missing required columns and lowercases headers", () => {
    expect(csvToRecords("Name,Price\nA,1").missing).toEqual(["category", "stock"])
    expect(csvToRecords("NAME,Category,Price,Stock\nA,Cookware,5,2").records[0]).toMatchObject({ name: "A", stock: "2" })
  })
  it("the shipped template is a valid import that passes productSchema", () => {
    const { records, missing } = csvToRecords(IMPORT_TEMPLATE_CSV)
    expect(missing).toEqual([])
    const r = recordToInput(records[0], ctx())
    expect(r.ok).toBe(true)
    if (r.ok) {
      const parsed = productSchema.safeParse(r.input)
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect(parsed.data.isActive).toBe(false)
        expect(parsed.data.highlights).toEqual(["Induction friendly", "Easy to clean", "Rust resistant"])
      }
    }
  })
})

describe("recordToInput", () => {
  const base = { name: "Steel Kadhai", category: "cookware", price: "899", stock: "5" }
  it("is always inactive and fills SEO within the limits", () => {
    const r = recordToInput({ ...base, name: "N".repeat(110) }, ctx())
    expect(r.ok && r.input.isActive).toBe(false)
    if (r.ok) {
      expect((r.input.seoTitle ?? "").length).toBeLessThanOrEqual(LIMITS.seoTitle.max)
      expect((r.input.seoDescription ?? "").length).toBeLessThanOrEqual(LIMITS.seoDescription.max)
    }
  })
  it("rejects an unknown or missing category and a bad shipping class", () => {
    expect(recordToInput({ ...base, category: "toys" }, ctx())).toMatchObject({ ok: false })
    expect(recordToInput({ ...base, category: "" }, ctx())).toMatchObject({ ok: false })
    expect(recordToInput({ ...base, shipping_class: "air" }, ctx())).toMatchObject({ ok: false })
  })
  it("matches category by name, case-insensitively", () => {
    expect(recordToInput({ ...base, category: "COOKWARE" }, ctx()).ok).toBe(true)
  })
  it("de-duplicates slugs inside one file", () => {
    const c = ctx()
    const a = recordToInput(base, c)
    const b = recordToInput(base, c)
    expect(a.ok && a.input.slug).toBe("steel-kadhai")
    expect(b.ok && b.input.slug).toBe("steel-kadhai-2")
  })
  it("leaves bad prices to productSchema", () => {
    const r = recordToInput({ ...base, price: "abc" }, ctx())
    expect(r.ok && productSchema.safeParse(r.input).success).toBe(false)
  })
})

describe("helpers", () => {
  it("slugify", () => {
    expect(slugify("Tom & Jerry's Café Mug (2 pc)!")).toBe("tom-and-jerry-s-cafe-mug-2-pc")
  })
  it("uniqueSlug respects the max length", () => {
    const base = "a".repeat(LIMITS.slug.max)
    const taken = new Set([base])
    expect(uniqueSlug(base, taken).length).toBeLessThanOrEqual(LIMITS.slug.max)
  })
  it("SEO text is capped without cutting mid-word", () => {
    expect(buildSeoTitle("Short", "BixiBay")).toBe("Short | BixiBay")
    expect(buildSeoDescription("X", "Cookware", "word ".repeat(80), "BixiBay").length).toBeLessThanOrEqual(LIMITS.seoDescription.max)
  })
})
