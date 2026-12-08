import { connection } from "next/server"
import { ImageResponse } from "next/og"
import { getStoreSettings } from "@/features/settings/queries"
import { getBrandLogo, resolveFavicon } from "@/features/settings/logo-default"
import { resolveThemeBrandPalette } from "@/features/settings/theme"
import { BrandMark } from "@/lib/brand-image"

export const size = { width: 64, height: 64 }
export const contentType = "image/png"

export default async function Icon() {
  await connection() // render per request: a build-time prerender would bake in the default icon
  const s = await getStoreSettings()
  const palette = resolveThemeBrandPalette(s.themePreset, s.themeCustom)
  const og = await resolveFavicon(s.faviconUrl, getBrandLogo(s.logoUrl))
  return new ImageResponse(<BrandMark size={64} palette={palette} logoUrl={og.src} logoReady={og.ready} />, size)
}
