import { afterEach, describe, expect, it, vi } from "vitest"
import { brandLogoStoragePath, faviconVersion, isBrandAssetPath, isBrandLogoUrl, pickBrandLogo, resolveFaviconPreview } from "./logo"

const SB = "https://abc.supabase.co"
const ID = "123e4567-e89b-12d3-a456-426614174000"
const good = `${SB}/storage/v1/object/public/product-images/brand/${ID}.webp`

describe("isBrandLogoUrl", () => {
  it("accepts our own uploaded logo file", () => {
    expect(isBrandLogoUrl(good, SB)).toBe(true)
  })
  it("rejects other hosts (the icon routes fetch this server-side)", () => {
    expect(isBrandLogoUrl(good.replace("abc.supabase.co", "evil.example.com"), SB)).toBe(false)
    expect(isBrandLogoUrl("https://127.0.0.1/x.webp", SB)).toBe(false)
  })
  it("rejects http, other folders, other file types, query strings and junk", () => {
    expect(isBrandLogoUrl(good.replace("https", "http"), SB)).toBe(false)
    expect(isBrandLogoUrl(good.replace("/brand/", "/products/"), SB)).toBe(false)
    expect(isBrandLogoUrl(good.replace(".webp", ".svg"), SB)).toBe(false)
    expect(isBrandLogoUrl(`${good}?x=1`, SB)).toBe(false)
    expect(isBrandLogoUrl("not a url", SB)).toBe(false)
  })
  it("rejects everything when the Supabase URL is not configured", () => {
    expect(isBrandLogoUrl(good, "")).toBe(false)
  })
})

describe("pickBrandLogo", () => {
  const files = { logo: 1000, favicon: 2000 }
  it("admin upload wins over the public/brand files", () => {
    const r = pickBrandLogo(good, files)
    expect(r).toMatchObject({ source: "admin", webSrc: good, ready: false })
  })
  it("uses public/brand files when nothing is uploaded", () => {
    const r = pickBrandLogo(null, files)
    expect(r).toMatchObject({ source: "default", webSrc: "/brand/logo.png", ready: true, hasFavicon: true })
  })
  it("works with logo.png only (no favicon.png)", () => {
    expect(pickBrandLogo(null, { logo: 1000, favicon: null })).toMatchObject({ source: "default", hasFavicon: false })
  })
  it("works with favicon.png only (no logo.png) and still tracks favicon version", () => {
    const r = pickBrandLogo(null, { logo: null, favicon: 2000 })
    expect(r).toMatchObject({ source: "glyph", webSrc: null, hasFavicon: true })
    expect(r.version).not.toBe(pickBrandLogo(null, { logo: null, favicon: 2001 }).version)
  })
  it("falls back to the generated glyph when nothing exists", () => {
    expect(pickBrandLogo(null, { logo: null, favicon: null })).toMatchObject({ source: "glyph", webSrc: null })
  })
  it("version changes when a file is replaced or a different upload is used", () => {
    expect(pickBrandLogo(null, files).version).not.toBe(pickBrandLogo(null, { ...files, logo: 1001 }).version)
    expect(pickBrandLogo(good, files).version).not.toBe(pickBrandLogo(good.replace("614174000", "614174999"), files).version)
  })
})

describe("storage helpers", () => {
  afterEach(() => vi.unstubAllEnvs())
  it("returns the bucket key for our own logo URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SB)
    expect(brandLogoStoragePath(good)).toBe(`brand/${ID}.webp`)
  })
  it("extracts the bucket key of an uploaded logo and ignores everything else", () => {
    expect(brandLogoStoragePath(good)).toBeNull() // env host is not abc.supabase.co in tests
    expect(brandLogoStoragePath(null)).toBeNull()
    expect(brandLogoStoragePath("https://evil.example.com/x.webp")).toBeNull()
  })
  it("keeps brand/ files out of the catalogue wipe", () => {
    expect(isBrandAssetPath(`brand/${ID}.webp`)).toBe(true)
    expect(isBrandAssetPath(`products/${ID}.webp`)).toBe(false)
    expect(isBrandAssetPath("brandy/x.webp")).toBe(false)
  })
})

describe("faviconVersion", () => {
  it("is empty without a favicon and changes with every new upload", () => {
    expect(faviconVersion(null)).toBe("")
    expect(faviconVersion(good)).not.toBe(faviconVersion(good.replace("614174000", "614174999")))
  })
})

describe("resolveFaviconPreview", () => {
  const fav = good.replace("614174000", "614174111")
  it("prefers uploaded custom favicon over everything else", () => {
    expect(
      resolveFaviconPreview({
        faviconUrl: fav,
        logoUrl: good,
        defaultFaviconSrc: "/brand/favicon.png",
        defaultLogoSrc: "/brand/logo.png",
      })
    ).toEqual({ src: fav, source: "uploaded-favicon", onWhiteBadge: false, uploaded: true })
  })
  it("auto-generates favicon from uploaded logo on a white badge when no custom favicon is set", () => {
    expect(
      resolveFaviconPreview({
        faviconUrl: null,
        logoUrl: good,
        defaultFaviconSrc: "/brand/favicon.png",
        defaultLogoSrc: "/brand/logo.png",
      })
    ).toEqual({ src: good, source: "auto-logo", onWhiteBadge: true, uploaded: true })
  })
  it("uses local public/brand/favicon.png when nothing is uploaded", () => {
    expect(
      resolveFaviconPreview({
        faviconUrl: null,
        logoUrl: null,
        defaultFaviconSrc: "/brand/favicon.png",
        defaultLogoSrc: "/brand/logo.png",
      })
    ).toEqual({ src: "/brand/favicon.png", source: "local-favicon", onWhiteBadge: false, uploaded: false })
  })
  it("falls back to local public/brand/logo.png when local favicon is absent", () => {
    expect(
      resolveFaviconPreview({
        faviconUrl: null,
        logoUrl: null,
        defaultFaviconSrc: null,
        defaultLogoSrc: "/brand/logo.png",
      })
    ).toEqual({ src: "/brand/logo.png", source: "local-logo", onWhiteBadge: false, uploaded: false })
  })
  it("falls back to built-in theme glyph when no uploads or local files exist", () => {
    expect(
      resolveFaviconPreview({
        faviconUrl: null,
        logoUrl: null,
        defaultFaviconSrc: null,
        defaultLogoSrc: null,
      })
    ).toEqual({ src: null, source: "glyph", onWhiteBadge: false, uploaded: false })
  })
})
