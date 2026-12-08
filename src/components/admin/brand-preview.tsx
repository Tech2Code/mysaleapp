"use client"

import Image from "next/image"
import { BrandGlyph } from "@/components/shared/brand-glyph"
import { cn } from "@/lib/utils"
import styles from "./brand-preview.module.css"

type Props = {
  shopName: string
  /** Uploaded logo (public URL) or "" / null. */
  logoUrl: string | null
  /** Uploaded favicon (public URL) or "" / null. */
  faviconUrl: string | null
  /** Default logo shipped in public/brand (null = the generated glyph is used). */
  defaultSrc: string | null
}

/** One image slot: the uploaded file on a white badge, the shipped default as-is, or the generated glyph. */
function Mark({ src, uploaded, px, imgClassName }: { src: string | null; uploaded: boolean; px: number; imgClassName: string }) {
  if (!src) {
    return (
      <span className={styles.glyphBox}>
        <BrandGlyph size={Math.round(px * 0.6)} />
      </span>
    )
  }
  return <Image src={src} alt="" fill sizes={`${px}px`} unoptimized={!uploaded} className={imgClassName} />
}

/**
 * Live preview of how the chosen logo / favicon will look in the browser tab, on a phone home screen and in the header.
 * It mirrors the real rules: an uploaded logo sits on a white badge, an uploaded favicon is shown as-is, and the tab icon
 * falls back to the logo, then the shipped default. Updates instantly after an upload, before Save.
 */
export function BrandPreview({ shopName, logoUrl, faviconUrl, defaultSrc }: Props) {
  const logoSrc = logoUrl || defaultSrc
  const logoUploaded = Boolean(logoUrl)
  const tabSrc = faviconUrl || logoSrc
  const tabUploadedLogo = !faviconUrl && logoUploaded // a logo used as the tab icon sits on a white badge

  return (
    <div className={styles.brandPreview} role="group" aria-label="Preview of your logo and favicon">
      <p className={styles.previewTitle}>Preview (updates before you save)</p>
      <div className={styles.previewRow}>
        <div className={styles.previewItem}>
          <div className={styles.tabMock}>
            <span className={cn(styles.tabIconBox, tabUploadedLogo && styles.badgeWhite)}>
              <Mark src={tabSrc} uploaded={Boolean(faviconUrl) || tabUploadedLogo} px={16} imgClassName={styles.tabIconImg} />
            </span>
            <span className={styles.tabName}>{shopName}</span>
          </div>
          <span className={styles.previewCaption}>Browser tab</span>
        </div>
        <div className={styles.previewItem}>
          <span className={cn(styles.appIcon, logoUploaded && styles.badgeWhite)}>
            <Mark src={logoSrc} uploaded={logoUploaded} px={56} imgClassName={styles.appIconImg} />
          </span>
          <span className={styles.previewCaption}>Phone home screen</span>
        </div>
        <div className={styles.previewItem}>
          <div className={styles.headerMock}>
            <span className={cn(styles.headerMark, logoUploaded && styles.badgeWhite)}>
              <Mark src={logoSrc} uploaded={logoUploaded} px={30} imgClassName={styles.headerMarkImg} />
            </span>
            <span>{shopName}</span>
          </div>
          <span className={styles.previewCaption}>Website header</span>
        </div>
      </div>
    </div>
  )
}
