import { connection } from "next/server"
import { ImageResponse } from "next/og"
import { getStoreSettings } from "@/features/settings/queries"
import { getBrandLogo, resolveOgLogo } from "@/features/settings/logo-default"
import { resolveThemeBrandPalette } from "@/features/settings/theme"
import { BrandMark } from "@/lib/brand-image"

export const size = { width: 180, height: 180 }
export const contentType = "image/png"

export default async function AppleIcon() {
  await connection()
  const s = await getStoreSettings()
  const palette = resolveThemeBrandPalette(s.themePreset, s.themeCustom)
  const og = await resolveOgLogo(getBrandLogo(s.logoUrl))
  return new ImageResponse(<BrandMark size={180} variant="maskable" palette={palette} logoUrl={og.src} logoReady={og.ready} />, size)
}
