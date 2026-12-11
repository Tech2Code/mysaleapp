import sharp from "sharp"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: async () => {} }))

import { brandFileReachable, getBrandLogo, resolveFavicon, resolveOgLogo } from "./logo-default"

const ADMIN = "https://abc.supabase.co/storage/v1/object/public/product-images/brand/123e4567-e89b-12d3-a456-426614174000.webp"

afterEach(() => vi.unstubAllGlobals())

async function webpBytes(): Promise<Buffer> {
  return sharp({ create: { width: 8, height: 8, channels: 4, background: "#c04e3f" } }).webp().toBuffer()
}

describe("resolveOgLogo", () => {
  it("re-encodes an uploaded WebP logo as PNG (satori draws WebP blank)", async () => {
    const body = await webpBytes()
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(body), { headers: { "content-type": "image/webp" } })))
    const r = await resolveOgLogo(getBrandLogo(ADMIN))
    expect(r.ready).toBe(false)
    expect(r.src?.startsWith("data:image/png;base64,")).toBe(true)
  })

  it("falls back to the public/brand default when the uploaded logo cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })))
    const r = await resolveOgLogo(getBrandLogo(ADMIN.replace("174000", "171111")))
    expect(r.ready).toBe(true)
    expect(r.src?.startsWith("data:image/png;base64,")).toBe(true)
  })

  it("falls back when the response is not an image or the fetch throws", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })))
    expect((await resolveOgLogo(getBrandLogo(ADMIN.replace("174000", "172222")))).ready).toBe(true)
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down") }))
    expect((await resolveOgLogo(getBrandLogo(ADMIN.replace("174000", "173333")))).ready).toBe(true)
  })

  it("uses the shipped default files when nothing is uploaded (favicon.png for the tab icon)", async () => {
    const logo = getBrandLogo(null)
    expect(logo.source).toBe("default")
    expect((await resolveOgLogo(logo)).ready).toBe(true)
    expect((await resolveOgLogo(logo, true)).src).not.toBe((await resolveOgLogo(logo)).src)
  })
})

const FAV = ADMIN.replace("174000", "17f001")

describe("resolveFavicon", () => {
  it("draws an uploaded favicon as-is (ready) and prefers it over the logo", async () => {
    const body = await webpBytes()
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(body), { headers: { "content-type": "image/webp" } })))
    const r = await resolveFavicon(FAV, getBrandLogo(ADMIN))
    expect(r.ready).toBe(true)
    expect(r.src?.startsWith("data:image/png;base64,")).toBe(true)
  })
  it("makes the tab icon from the uploaded logo when there is no favicon (logo sits on a white badge)", async () => {
    const body = await webpBytes()
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(body), { headers: { "content-type": "image/webp" } })))
    const r = await resolveFavicon(null, getBrandLogo(ADMIN.replace("174000", "17f002")))
    expect(r.ready).toBe(false)
    expect(r.src?.startsWith("data:image/png;base64,")).toBe(true)
  })
  it("falls back to the default files when the favicon file is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("gone", { status: 400 })))
    const r = await resolveFavicon(FAV.replace("f001", "f003"), getBrandLogo(null))
    expect(r.ready).toBe(true)
  })
})

describe("brandFileReachable", () => {
  it("hides a logo whose file is gone from storage (the bug where the header showed a broken image)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })))
    expect(await brandFileReachable(ADMIN)).toBeNull()
  })
  it("keeps a reachable logo, and keeps it on a network error or server error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 200 })))
    expect(await brandFileReachable(ADMIN)).toBe(ADMIN)
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline") }))
    expect(await brandFileReachable(ADMIN)).toBe(ADMIN)
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })))
    expect(await brandFileReachable(ADMIN)).toBe(ADMIN)
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 429 })))
    expect(await brandFileReachable(ADMIN)).toBe(ADMIN)
  })
  it("passes null through without a request", async () => {
    expect(await brandFileReachable(null)).toBeNull()
  })
})
