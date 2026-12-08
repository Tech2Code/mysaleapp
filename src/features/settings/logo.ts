/** Folder inside the public `product-images` bucket that holds the owner's brand logo. */
export const BRAND_LOGO_FOLDER = "brand"

const LOGO_PATH = new RegExp(`/storage/v1/object/public/product-images/${BRAND_LOGO_FOLDER}/[0-9a-f-]{36}\\.webp$`, "i")

/** Storage key (inside the bucket) of an uploaded logo URL, or null if it is not one of ours. */
export function brandLogoStoragePath(value: string | null | undefined): string | null {
  if (!value || !isBrandLogoUrl(value)) return null
  return decodeURIComponent(new URL(value).pathname.split("/product-images/")[1] ?? "") || null
}

/** Files under `brand/` belong to Settings, not to the catalogue: "Clear test data" must leave them alone. */
export function isBrandAssetPath(storagePath: string): boolean {
  return storagePath.startsWith(`${BRAND_LOGO_FOLDER}/`)
}

/**
 * Only our own Supabase storage URLs are accepted: the icon routes fetch this URL on the server (next/og),
 * so an arbitrary https URL would be an SSRF / hot-linking hole.
 */
export function isBrandLogoUrl(value: string, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  try {
    const u = new URL(value)
    const host = supabaseUrl ? new URL(supabaseUrl).host : null
    return u.protocol === "https:" && !!host && u.host === host && LOGO_PATH.test(u.pathname) && !u.search
  } catch {
    return false
  }
}

export type DefaultBrandFiles = {
  /** mtime (ms) of public/brand/logo.png, or null when the file is missing. */
  logo: number | null
  /** mtime (ms) of public/brand/favicon.png, or null when the file is missing. */
  favicon: number | null
}

export type BrandLogo = {
  /** admin = uploaded in Settings, default = public/brand files, glyph = generated gift-box mark. */
  source: "admin" | "default" | "glyph"
  /** URL for the browser (<Image>): the admin URL, or /brand/logo.png. */
  webSrc: string | null
  /** The `public/brand` files are finished badges (rounded, with their own background); admin logos are placed on white. */
  ready: boolean
  /** Whether a favicon.png exists to use for the tab icon (only for source "default"). */
  hasFavicon: boolean
  /** Changes whenever the logo in use changes (cache-busting token for icon URLs). */
  version: string
}

/** Cache-busting token for the tab-icon URL: changes when a favicon is uploaded, replaced or removed. */
export function faviconVersion(faviconUrl: string | null): string {
  return faviconUrl ? `f${faviconUrl.slice(-14, -5)}` : ""
}

/** Pure priority rule: admin upload, then public/brand files, then the generated glyph. */
export function pickBrandLogo(adminUrl: string | null, files: DefaultBrandFiles): BrandLogo {
  if (adminUrl) {
    return { source: "admin", webSrc: adminUrl, ready: false, hasFavicon: false, version: `a${adminUrl.slice(-14, -5)}` }
  }
  if (files.logo !== null) {
    return {
      source: "default",
      webSrc: "/brand/logo.png",
      ready: true,
      hasFavicon: files.favicon !== null,
      version: `d${files.logo.toString(36)}${(files.favicon ?? 0).toString(36)}`,
    }
  }
  return { source: "glyph", webSrc: null, ready: false, hasFavicon: false, version: "g" }
}
