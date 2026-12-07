import { BRAND_PALETTE, BrandGlyph } from "@/components/shared/brand-glyph"
import type { ThemeBrandPalette } from "@/features/settings/theme"

export type BrandMarkVariant = "badge" | "maskable"

type PaletteInput = Pick<ThemeBrandPalette, "boxColor" | "ribbon" | "accent" | "gradient" | "borderColor">

/**
 * Shared JSX for generated icons (rendered by next/og ImageResponse for favicon, Apple icon,
 * PWA icons, and OG image).
 *
 * - `badge`: rounded-square brand mark matching the header LogoMark (optionally inset with
 *   transparent padding so Android's native PWA splash screen renders it at a refined size).
 * - `maskable`: full-bleed edge-to-edge brand gradient with the glyph centered inside the
 *   80% safe zone (required for Android adaptive icons and iOS apple-touch-icon).
 */
export function BrandMark({
  size,
  padding = 0,
  variant = "badge",
  palette = BRAND_PALETTE,
  logoUrl = null,
  logoReady = false,
}: {
  size: number
  padding?: number
  variant?: BrandMarkVariant
  palette?: PaletteInput
  /** Owner-uploaded logo: replaces the glyph and sits on white instead of the theme gradient. */
  logoUrl?: string | null
  /** The logo is already a finished rounded badge (public/brand default): draw it as-is instead of placing it on white. */
  logoReady?: boolean
}) {
  const background = logoUrl ? "#FFFFFF" : palette.gradient
  const mark = (px: number) =>
    logoUrl ? (
      // next/og renders plain <img>; next/image is not available inside ImageResponse
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt="" width={px} height={px} style={{ objectFit: "contain" }} />
    ) : (
      <BrandGlyph size={px} boxColor={palette.boxColor} ribbon={palette.ribbon} accent={palette.accent} />
    )

  if (logoUrl && logoReady) {
    // maskable/Apple icons are full-bleed: enlarge the badge so its own rounded frame is cropped away (corners filled)
    const px = variant === "maskable" ? Math.round(size * 1.25) : size - padding * 2
    return (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", background: variant === "maskable" ? palette.gradient : "transparent" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoUrl} alt="" width={px} height={px} />
      </div>
    )
  }

  if (variant === "maskable") {
    return (
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background,
        }}
      >
        {mark(Math.round(size * 0.56))}
      </div>
    )
  }

  const inner = size - padding * 2
  const radius = Math.round(inner * 0.28)
  const border = Math.max(1, Math.round(inner * 0.025))
  const glyphSize = Math.round(inner * (logoUrl ? 0.72 : 0.64))

  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
      }}
    >
      <div
        style={{
          width: inner,
          height: inner,
          borderRadius: radius,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background,
          border: `${border}px solid ${logoUrl ? "rgba(0, 0, 0, 0.08)" : palette.borderColor}`,
        }}
      >
        {mark(glyphSize)}
      </div>
    </div>
  )
}
