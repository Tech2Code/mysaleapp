import "server-only"
import { readFileSync, statSync } from "node:fs"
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

const adminPngCache = new Map<string, string>()

/**
 * next/og (satori) draws WebP as a BLANK image, and the admin logo is stored as WebP, so it is re-encoded to PNG here.
 * Any failure (fetch error, oversize, sharp missing) returns null and the caller falls back to the default files / glyph.
 */
async function adminLogoPng(url: string): Promise<string | null> {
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
    console.warn("[brand-logo] could not prepare the uploaded logo for icons, using the default instead:", err instanceof Error ? err.message : err)
    return null
  }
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
