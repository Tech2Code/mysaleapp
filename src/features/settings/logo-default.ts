import "server-only"
import { readFileSync, statSync } from "node:fs"
import { connection } from "next/server"
import path from "node:path"
import { pickBrandLogo, type BrandLogo } from "./logo"

/** Offline default logo/favicon shipped in the repo (`public/brand/`). The dev replaces these files to change the default. */
const DIR = path.join(process.cwd(), "public", "brand")

function mtime(file: string): number | null {
  try {
    return Math.round(statSync(path.join(DIR, file)).mtimeMs)
  } catch {
    return null
  }
}

export function getBrandLogo(adminUrl: string | null): BrandLogo {
  return pickBrandLogo(adminUrl, { logo: mtime("logo.png"), favicon: mtime("favicon.png") })
}

/** next/og cannot fetch our own site while rendering, so the default files are inlined as data URIs. */
export function brandFileDataUri(file: "logo.png" | "favicon.png"): string | null {
  try {
    return `data:image/png;base64,${readFileSync(path.join(DIR, file)).toString("base64")}`
  } catch {
    return null
  }
}

/**
 * An uploaded logo whose file is gone from storage (404/400) must not be shown: the header would render a broken image and the
 * icon routes would fall back silently. Network, 5xx and 408/429 answers count as reachable so a blip never hides a good logo.
 */
export async function brandFileReachable(url: string | null): Promise<string | null> {
  if (!url) return null
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3000) })
    // only "the file is gone" hides the logo: a 408 / 429 (timeout, rate limit) is a blip, and this result is cached for hours
    return res.status === 400 || res.status === 403 || res.status === 404 || res.status === 410 ? null : url
  } catch {
    return url
  }
}

const adminPngCache = new Map<string, string>()

/**
 * next/og (satori) draws WebP as a BLANK image, and the admin logo is stored as WebP, so it is re-encoded to PNG here.
 * Any failure (fetch error, oversize, sharp missing) returns null and the caller falls back to the default files / glyph.
 */
async function adminLogoPng(url: string): Promise<string | null> {
  // Fetching during build prerender fails and would bake the default icon in: render these routes per request instead.
  await connection()
  const hit = adminPngCache.get(url)
  if (hit) return hit
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > 2_000_000) return null
    const { default: sharp } = await import("sharp") // ships with Next (image optimiser); not a direct dependency
    const png = await sharp(bytes).resize(512, 512, { fit: "inside", withoutEnlargement: true }).png().toBuffer()
    const uri = `data:image/png;base64,${png.toString("base64")}`
    if (adminPngCache.size >= 4) adminPngCache.clear()
    adminPngCache.set(url, uri)
    return uri
  } catch (err) {
    console.warn("[brand-logo] could not prepare the uploaded logo for icons, using the default instead:", err instanceof Error ? err.message : "unknown error")
    return null
  }
}

/**
 * Browser tab icon. Order: uploaded favicon (drawn as-is, it is already a finished icon), then everything resolveOgLogo
 * does with `tab`: uploaded logo on a white badge, public/brand/favicon.png, public/brand/logo.png, generated glyph.
 */
export async function resolveFavicon(faviconUrl: string | null, logo: BrandLogo): Promise<{ src: string | null; ready: boolean }> {
  if (faviconUrl) {
    const png = await adminLogoPng(faviconUrl)
    if (png) return { src: png, ready: true }
  }
  return resolveOgLogo(logo, true)
}

/**
 * The image next/og should draw (favicon, Apple/PWA icons, share image) and whether it is already a finished badge.
 * Order: admin upload (as PNG), then public/brand files (`tab` = browser favicon, prefers favicon.png), then null = generated glyph.
 */
export async function resolveOgLogo(logo: BrandLogo, tab = false): Promise<{ src: string | null; ready: boolean }> {
  if (logo.source === "admin" && logo.webSrc) {
    const png = await adminLogoPng(logo.webSrc)
    if (png) return { src: png, ready: false }
  }
  const file = (tab ? brandFileDataUri("favicon.png") : null) ?? brandFileDataUri("logo.png")
  return file ? { src: file, ready: true } : { src: null, ready: false }
}
