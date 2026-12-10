import { LIMITS } from "@/lib/validation"
import { SHIPPING_CLASSES, type ShippingClass } from "./types"
import type { ProductInput } from "./schema"

/** Rows per server call. Keeps each request small even for a 3000-row sheet. */
export const IMPORT_BATCH_SIZE = 100
export const IMPORT_MAX_ROWS = 5000

export const IMPORT_COLUMNS = [
  "name",
  "category",
  "price",
  "mrp",
  "stock",
  "image_urls",
  "short_description",
  "description",
  "highlights",
  "weight_grams",
  "shipping_class",
  "slug",
  "seo_title",
  "seo_description",
] as const
export const IMPORT_REQUIRED_COLUMNS = ["name", "category", "price", "stock"] as const

export const IMPORT_TEMPLATE_CSV = [
  IMPORT_COLUMNS.join(","),
  'Steel Kadhai 3 L,Cookware,899,1199,25,,"Heavy-base kadhai for everyday cooking","Durable stainless steel kadhai with a flat base and riveted handles.",Induction friendly|Easy to clean|Rust resistant,1200,standard,,,',
].join("\n")

export type ImportRecord = Record<string, string>

/** RFC 4180 CSV: quoted fields, "" escapes, CRLF/LF, BOM. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  const src = text.replace(/^﻿/, "")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      row.push(field)
      field = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++
      row.push(field)
      field = ""
      if (row.some((c) => c.trim() !== "")) rows.push(row)
      row = []
    } else field += ch
  }
  row.push(field)
  if (row.some((c) => c.trim() !== "")) rows.push(row)
  return rows
}

/** Header names are matched case-insensitively. Returns records keyed by header plus any missing required columns. */
export function csvToRecords(text: string): { records: ImportRecord[]; missing: string[] } {
  const [header, ...body] = parseCsv(text)
  if (!header) return { records: [], missing: [...IMPORT_REQUIRED_COLUMNS] }
  const keys = header.map((h) => h.trim().toLowerCase())
  const missing = IMPORT_REQUIRED_COLUMNS.filter((c) => !keys.includes(c))
  const records = body.map((cells) => {
    const rec: ImportRecord = {}
    keys.forEach((k, i) => {
      if (k) rec[k] = (cells[i] ?? "").trim()
    })
    return rec
  })
  return { records, missing }
}

export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.slug.max)
    .replace(/-+$/g, "")
}

/** Cut at a word boundary so SEO text never ends mid-word. */
export function trimTo(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:|-]+$/, "")}…`
}

export function buildSeoTitle(name: string, shopName: string): string {
  const full = `${name} | ${shopName}`
  return full.length <= LIMITS.seoTitle.max ? full : trimTo(name, LIMITS.seoTitle.max)
}

export function buildSeoDescription(name: string, category: string, shortDescription: string, shopName: string): string {
  const base = shortDescription || `Buy ${name} online in ${category} at ${shopName}. Easy UPI payment and delivery across India.`
  return trimTo(base, LIMITS.seoDescription.max)
}

/** `base`, then `base-2`, `base-3`… until one is not in `taken`. Adds the result to `taken`. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  let slug = base
  for (let n = 2; taken.has(slug); n++) {
    const suffix = `-${n}`
    slug = `${base.slice(0, LIMITS.slug.max - suffix.length)}${suffix}`
  }
  taken.add(slug)
  return slug
}

export type ImportCategory = { id: string; name: string; slug: string }
export type RecordResult = { ok: true; input: ProductInput } | { ok: false; error: string }

const list = (s: string | undefined) =>
  (s ?? "")
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean)

/**
 * One CSV record → product form input. Always inactive (a draft the owner reviews, then activates).
 * Field-level validation is left to `productSchema`; this only maps columns and fills SEO/slug.
 */
export function recordToInput(
  rec: ImportRecord,
  ctx: { categories: ImportCategory[]; shopName: string; takenSlugs: Set<string> }
): RecordResult {
  const name = (rec.name ?? "").trim()
  if (!name) return { ok: false, error: "name is required" }
  const catKey = (rec.category ?? "").trim().toLowerCase()
  if (!catKey) return { ok: false, error: "category is required" }
  const category = ctx.categories.find((c) => c.slug === catKey || c.name.toLowerCase() === catKey)
  if (!category) return { ok: false, error: `category "${rec.category}" does not exist` }
  const shipping = (rec.shipping_class || "standard").toLowerCase()
  if (!(SHIPPING_CLASSES as readonly string[]).includes(shipping)) {
    return { ok: false, error: `shipping_class must be one of ${SHIPPING_CLASSES.join(", ")}` }
  }
  const baseSlug = slugify(rec.slug || name)
  if (baseSlug.length < LIMITS.slug.min) return { ok: false, error: "could not make a URL slug from the name" }
  const short = rec.short_description ?? ""
  return {
    ok: true,
    input: {
      name,
      slug: uniqueSlug(baseSlug, ctx.takenSlugs),
      description: rec.description ?? "",
      price: rec.price ?? "",
      compareAtPrice: rec.mrp ? rec.mrp : null,
      images: list(rec.image_urls),
      categoryId: category.id,
      stock: rec.stock ?? "",
      weightGrams: rec.weight_grams ?? "",
      shippingClass: shipping as ShippingClass,
      shortDescription: short,
      highlights: list(rec.highlights),
      specs: [],
      variants: [],
      careInstructions: null,
      reviewAspects: [],
      isActive: false,
      isFeatured: false,
      seoTitle: rec.seo_title || buildSeoTitle(name, ctx.shopName),
      seoDescription: rec.seo_description || buildSeoDescription(name, category.name, short, ctx.shopName),
    },
  }
}
