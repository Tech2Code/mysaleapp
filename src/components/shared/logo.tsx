"use client"

import Image from "next/image"
import { BRAND_PALETTE, BrandGlyph } from "./brand-glyph"
import { ScrollLink } from "./scroll-link"
import { useStoreSettings } from "@/components/store/store-settings-provider"
import { cn } from "@/lib/utils"
import styles from "./shared.module.css"

/** Owner's uploaded logo (Admin → Settings → Theme & Appearance) when set, otherwise the built-in glyph. */
export function LogoMark({ className }: { className?: string }) {
  const { brandLogoSrc, brandLogoReady } = useStoreSettings()
  return (
    <span
      aria-hidden
      className={cn(
        styles.logoMarkBox,
        brandLogoSrc && (brandLogoReady ? styles.logoMarkReady : styles.logoMarkPhoto),
        className
      )}
    >
      {brandLogoSrc ? (
        <Image src={brandLogoSrc} alt="" fill sizes="48px" unoptimized={brandLogoReady} className={brandLogoReady ? styles.logoPhotoReady : styles.logoPhoto} />
      ) : (
        <>
          <span className={styles.logoSheen} />
          <BrandGlyph
            size={24}
            boxColor={BRAND_PALETTE.boxColor}
            ribbon={BRAND_PALETTE.ribbon}
            accent="var(--store-accent-hover)"
            className={styles.glyphRelative}
          />
        </>
      )}
    </span>
  )
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  const { shopName } = useStoreSettings()
  return (
    <ScrollLink href={href} className={cn(styles.logoLink, className)} aria-label={`${shopName} home`}>
      <LogoMark className={styles.logoMarkHover} />
      <span className={styles.shopNameText}>{shopName}</span>
    </ScrollLink>
  )
}
