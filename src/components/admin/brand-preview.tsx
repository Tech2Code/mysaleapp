"use client"

import {
  GlobeIcon,
  InfoIcon,
  LayoutTemplateIcon,
  Loader2Icon,
  MoonIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  Trash2Icon,
  UploadCloudIcon,
  XIcon,
  ZoomInIcon,
} from "lucide-react"
import Image from "next/image"
import { useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { BrandGlyph } from "@/components/shared/brand-glyph"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { BRAND_LOGO_FOLDER, resolveFaviconPreview } from "@/features/settings/logo"
import { getBrowserSupabase } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import styles from "./brand-preview.module.css"

const MAX_INPUT_BYTES = 25 * 1024 * 1024
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/avif"]
const UNDO_MS = 6000

type PreviewTabId = "app" | "tab" | "header"
type PreviewMode = "light" | "dark"

export type BrandAssetsStudioProps = {
  shopName: string
  /** Uploaded logo (public URL) or "" / null. */
  logoUrl: string | null
  /** Uploaded favicon (public URL) or "" / null. */
  faviconUrl: string | null
  /** Default logo shipped in public/brand/logo.png (null when absent). */
  defaultLogoSrc: string | null
  /** Default favicon shipped in public/brand/favicon.png (null when absent). */
  defaultFaviconSrc: string | null
  logoError?: string
  faviconError?: string
  onLogoChange: (next: string) => void
  onFaviconChange: (next: string) => void
  onLogoUploadingChange?: (busy: boolean) => void
  onFaviconUploadingChange?: (busy: boolean) => void
}

/** One image slot: uploaded file, shipped default as-is, or generated theme glyph. */
function Mark({ src, px, imgClassName }: { src: string | null; px: number; imgClassName: string }) {
  if (!src) {
    return (
      <span className={styles.glyphBox}>
        <BrandGlyph size={Math.round(px * 0.6)} />
      </span>
    )
  }
  return <Image src={src} alt="" fill sizes={`${px}px`} unoptimized className={imgClassName} />
}

/** Dedicated single-asset upload card with drag-and-drop, 1-click replace, checkerboard preview & Undo remove. */
function BrandAssetSlot({
  noun,
  title,
  hint,
  value,
  fallbackSrc,
  sourceLabel,
  sourceTone,
  error,
  onChange,
  onUploadingChange,
  onInspect,
  onRemoved,
}: {
  noun: "logo" | "favicon"
  title: string
  hint: string
  value: string | null
  fallbackSrc: string | null
  sourceLabel: string
  sourceTone: "uploaded" | "auto" | "default"
  error?: string
  onChange: (next: string) => void
  onUploadingChange?: (busy: boolean) => void
  onInspect: (item: { src: string; title: string; canRemove: boolean; onRemove: () => void }) => void
  onRemoved?: () => void
}) {
  const inputId = useId()
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    onUploadingChange?.(uploading)
  }, [uploading, onUploadingChange])

  const activeSrc = value || fallbackSrc
  const hasUpload = Boolean(value)

  const uploadFile = async (files: FileList | null) => {
    const supabase = getBrowserSupabase()
    const file = files?.[0]
    if (!file || !supabase || uploading) return

    if (file.size > MAX_INPUT_BYTES) {
      toast.warning("File over 25 MB was skipped. Pick a smaller image.")
      return
    }
    if (!ACCEPTED.includes(file.type)) {
      toast.warning(`Only JPG, PNG, WebP or AVIF images are supported for the ${noun}.`)
      return
    }

    setUploading(true)
    try {
      const { default: imageCompression } = await import("browser-image-compression")
      const compressed = await imageCompression(file, {
        maxWidthOrHeight: 512,
        maxSizeMB: 0.2,
        fileType: "image/webp",
        useWebWorker: false,
      })
      const form = new FormData()
      form.append("folder", BRAND_LOGO_FOLDER)
      form.append("file", new File([compressed], "brand.webp", { type: "image/webp" }))
      const res = await fetch("/admin/upload", { method: "POST", body: form })
      const body = (await res.json().catch(() => null)) as { ok?: boolean; publicUrl?: string; error?: string } | null
      if (!res.ok || !body?.ok || !body.publicUrl) {
        throw new Error(body?.error || "Could not upload image.")
      }
      // Brand files are never deleted from the browser; saveStoreSettings prunes unused uploads on the server.
      if (!mountedRef.current) return
      onChange(body.publicUrl)
      toast.success(`${noun === "logo" ? "Logo" : "Favicon"} uploaded`, {
        description: "Check the live preview, then click Save settings to publish.",
      })
    } catch (err) {
      const reason = err instanceof Error ? err.message : "unknown error"
      toast.error(`Couldn't upload ${file.name}: ${reason}`)
    } finally {
      if (mountedRef.current) setUploading(false)
    }
  }

  const handleRemove = () => {
    if (!value) return
    const previous = value
    onRemoved?.()
    onChange("")
    toast(`${noun === "logo" ? "Logo" : "Favicon"} removed`, {
      description: "Not saved yet.",
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => onChange(previous),
      },
    })
  }

  return (
    <div
      className={cn(styles.assetCard, dragging && styles.assetCardDragging)}
      onDragOver={(e) => {
        e.preventDefault()
        if (!uploading) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void uploadFile(e.dataTransfer.files)
      }}
    >
      <div className={styles.assetCardHeader}>
        <div className={styles.assetHeadingGroup}>
          <span className={styles.assetTitle}>{title}</span>
          <span
            className={cn(
              styles.sourceBadge,
              sourceTone === "uploaded" && styles.sourceBadgeUploaded,
              sourceTone === "auto" && styles.sourceBadgeAuto
            )}
          >
            {sourceLabel}
          </span>
        </div>
      </div>

      <div className={styles.assetMainRow}>
        <button
          type="button"
          className={styles.assetThumbBtn}
          disabled={!activeSrc}
          onClick={() => {
            if (!activeSrc) return
            onInspect({
              src: activeSrc,
              title: `${title} preview`,
              canRemove: hasUpload,
              onRemove: handleRemove,
            })
          }}
          aria-label={activeSrc ? `Inspect ${title}` : `${title} preview`}
          title={activeSrc ? "Click to inspect full size" : undefined}
        >
          <Mark src={activeSrc} px={64} imgClassName={styles.assetThumbImg} />
          {activeSrc && (
            <span className={styles.thumbZoomHint} aria-hidden>
              <ZoomInIcon className={styles.icon14} />
            </span>
          )}
        </button>

        <div className={styles.assetDetailsCol}>
          <p className={styles.assetHint}>{hint}</p>
          <div className={styles.assetActionRow}>
            <label
              htmlFor={inputId}
              className={cn(styles.uploadActionBtn, uploading && styles.uploadActionBtnBusy)}
            >
              {uploading ? (
                <Loader2Icon className={cn(styles.icon14, styles.spinIcon)} aria-hidden />
              ) : hasUpload ? (
                <RefreshCwIcon className={styles.icon14} aria-hidden />
              ) : (
                <UploadCloudIcon className={styles.icon14} aria-hidden />
              )}
              <span>{uploading ? "Uploading…" : hasUpload ? `Replace ${noun}` : `Upload ${noun}`}</span>
              <input
                id={inputId}
                type="file"
                accept={ACCEPTED.join(",")}
                disabled={uploading}
                className={styles.srOnly}
                onChange={(e) => {
                  void uploadFile(e.target.files)
                  e.target.value = ""
                }}
              />
            </label>

            {hasUpload && (
              <button
                type="button"
                className={styles.removeActionBtn}
                onClick={handleRemove}
                disabled={uploading}
                aria-label={`Remove uploaded ${noun}`}
              >
                <Trash2Icon className={styles.icon14} aria-hidden />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className={styles.assetErrorText}>
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Modern Brand Assets & Live Preview Studio:
 * - Desktop: 2-column split (Upload controls + Custom Favicon switch on left; sticky Light/Dark Live Preview stage on right).
 * - Mobile (< 640px): Native app feel with full-width thumb-friendly asset cards, switch row, and segmented preview switcher.
 */
export function BrandAssetsStudio({
  shopName,
  logoUrl,
  faviconUrl,
  defaultLogoSrc,
  defaultFaviconSrc,
  logoError,
  faviconError,
  onLogoChange,
  onFaviconChange,
  onLogoUploadingChange,
  onFaviconUploadingChange,
}: BrandAssetsStudioProps) {
  const switchId = useId()
  const [previewMode, setPreviewMode] = useState<PreviewMode>("light")
  const [mobileTab, setMobileTab] = useState<PreviewTabId>("app")
  const [customFaviconOn, setCustomFaviconOn] = useState(Boolean(faviconUrl))
  const [prevFaviconProp, setPrevFaviconProp] = useState(faviconUrl)
  const [keepCustomOpen, setKeepCustomOpen] = useState(false)
  const [inspectItem, setInspectItem] = useState<{
    src: string
    title: string
    canRemove: boolean
    onRemove: () => void
  } | null>(null)

  if (faviconUrl !== prevFaviconProp) {
    setPrevFaviconProp(faviconUrl)
    if (faviconUrl) {
      setCustomFaviconOn(true)
    } else if (!keepCustomOpen) {
      setCustomFaviconOn(false)
    }
    if (keepCustomOpen) setKeepCustomOpen(false)
  }

  const effectiveFaviconUrl = customFaviconOn ? faviconUrl : null
  const resolvedTab = resolveFaviconPreview({
    faviconUrl: effectiveFaviconUrl,
    logoUrl,
    defaultFaviconSrc,
    defaultLogoSrc,
  })

  const logoSrc = logoUrl || defaultLogoSrc
  const logoUploaded = Boolean(logoUrl)
  const shortAppName = (shopName || "Your shop").trim().slice(0, 12)
  const hostSlug = (shopName || "yourshop")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 18) || "yourshop"

  const logoSourceLabel = logoUploaded ? "Uploaded" : defaultLogoSrc ? "Project default" : "Built-in mark"
  const logoSourceTone: "uploaded" | "auto" | "default" = logoUploaded ? "uploaded" : "default"

  const autoFaviconNote =
    resolvedTab.source === "auto-logo"
      ? "Auto-generated from your uploaded logo."
      : resolvedTab.source === "local-favicon"
        ? "Using project default favicon (public/brand/favicon.png)."
        : resolvedTab.source === "local-logo"
          ? "Auto-generated from project default logo (public/brand/logo.png)."
          : "Using built-in theme mark."

  const handleToggleCustomFavicon = (checked: boolean) => {
    setCustomFaviconOn(checked)
    if (!checked && faviconUrl) {
      const prev = faviconUrl
      onFaviconChange("")
      toast("Switched to automatic favicon", {
        description: logoUrl ? "Tab icon will follow your uploaded logo." : "Tab icon will use the project default.",
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: () => {
            setCustomFaviconOn(true)
            onFaviconChange(prev)
          },
        },
      })
    }
  }

  return (
    <div className={styles.brandStudio}>
      <div className={styles.studioGrid}>
        {/* Left column: Upload controls */}
        <div className={styles.controlsCol}>
          <BrandAssetSlot
            noun="logo"
            title="Store logo"
            hint="Square PNG/WebP (min 512×512, transparent or white background). Powers your header, installed app icon, share card, and automatic favicon."
            value={logoUrl}
            fallbackSrc={defaultLogoSrc}
            sourceLabel={logoSourceLabel}
            sourceTone={logoSourceTone}
            error={logoError}
            onChange={onLogoChange}
            onUploadingChange={onLogoUploadingChange}
            onInspect={setInspectItem}
          />

          <div className={styles.faviconSectionCard}>
            <div className={styles.faviconToggleRow}>
              <div className={styles.faviconToggleText}>
                <label htmlFor={switchId} className={styles.faviconToggleLabel}>
                  Use separate custom favicon
                </label>
                <p className={styles.faviconToggleDesc}>
                  Off by default — your browser tab icon automatically updates whenever you change your logo.
                </p>
              </div>
              <Switch
                id={switchId}
                checked={customFaviconOn}
                onCheckedChange={handleToggleCustomFavicon}
              />
            </div>

            {!customFaviconOn ? (
              <div className={styles.autoFaviconStrip}>
                <span className={cn(styles.autoFaviconThumb, resolvedTab.onWhiteBadge && styles.badgeWhite)}>
                  <Mark
                    src={resolvedTab.src}
                    px={28}
                    imgClassName={styles.autoFaviconImg}
                  />
                </span>
                <div className={styles.autoFaviconMeta}>
                  <span className={styles.autoFaviconBadge}>
                    <SparklesIcon className={styles.icon12} aria-hidden />
                    {resolvedTab.source === "auto-logo" ? "Auto from logo" : "Project default"}
                  </span>
                  <p className={styles.autoFaviconNote}>{autoFaviconNote}</p>
                </div>
              </div>
            ) : (
              <div className={styles.customFaviconWrap}>
                <BrandAssetSlot
                  noun="favicon"
                  title="Custom browser favicon"
                  hint="Simple, bold square mark (min 64×64) that stays crisp at 16px in browser tabs. Turn the switch off anytime to revert to automatic."
                  value={faviconUrl}
                  fallbackSrc={resolvedTab.src}
                  sourceLabel={faviconUrl ? "Custom override" : resolvedTab.source === "auto-logo" ? "Auto from logo" : "Project default"}
                  sourceTone={faviconUrl ? "uploaded" : resolvedTab.source === "auto-logo" ? "auto" : "default"}
                  error={faviconError}
                  onChange={onFaviconChange}
                  onUploadingChange={onFaviconUploadingChange}
                  onInspect={setInspectItem}
                  onRemoved={() => {
                    setKeepCustomOpen(true)
                  }}
                />
              </div>
            )}
          </div>

          <div className={styles.appUpdateNote} role="note">
            <InfoIcon className={styles.appUpdateIcon} aria-hidden />
            <p className={styles.appUpdateText}>
              <strong>Installed app icons:</strong> After saving, Android &amp; Desktop installed apps automatically refresh their icon within 24–72 hours. On iPhone/iPad, Safari locks home-screen icons at install — users need to remove and re-add the app to see the new icon.
            </p>
          </div>
        </div>

        {/* Right column: Sticky Live Preview Stage */}
        <div
          className={styles.previewStage}
          data-preview-mode={previewMode}
          role="region"
          aria-label="Live brand preview"
        >
          <div className={styles.previewHeaderRow}>
            <div className={styles.previewHeadingGroup}>
              <p className={styles.previewTitle}>Live preview</p>
              <span className={styles.previewTag}>Before save</span>
            </div>
            <div className={styles.previewModeGroup} role="group" aria-label="Preview surface lighting">
              <button
                type="button"
                className={cn(styles.previewModeBtn, previewMode === "light" && styles.previewModeBtnActive)}
                aria-pressed={previewMode === "light"}
                onClick={() => setPreviewMode("light")}
              >
                <SunIcon className={styles.icon12} aria-hidden />
                <span>Light</span>
              </button>
              <button
                type="button"
                className={cn(styles.previewModeBtn, previewMode === "dark" && styles.previewModeBtnActive)}
                aria-pressed={previewMode === "dark"}
                onClick={() => setPreviewMode("dark")}
              >
                <MoonIcon className={styles.icon12} aria-hidden />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* Mobile-only segmented preview switcher (hidden on >= 640px) */}
          <div className={styles.mobilePreviewTabs} role="tablist" aria-label="Choose preview surface">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "app"}
              className={cn(styles.mobilePreviewTabBtn, mobileTab === "app" && styles.mobilePreviewTabActive)}
              onClick={() => setMobileTab("app")}
            >
              <SmartphoneIcon className={styles.icon14} aria-hidden />
              <span>App icon</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "tab"}
              className={cn(styles.mobilePreviewTabBtn, mobileTab === "tab" && styles.mobilePreviewTabActive)}
              onClick={() => setMobileTab("tab")}
            >
              <GlobeIcon className={styles.icon14} aria-hidden />
              <span>Browser tab</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "header"}
              className={cn(styles.mobilePreviewTabBtn, mobileTab === "header" && styles.mobilePreviewTabActive)}
              onClick={() => setMobileTab("header")}
            >
              <LayoutTemplateIcon className={styles.icon14} aria-hidden />
              <span>Header</span>
            </button>
          </div>

          <div className={styles.previewCanvas}>
            {/* 1. Installed App Icon (Mobile Home Screen + Desktop App) */}
            <div className={cn(styles.previewCard, mobileTab !== "app" && styles.mobileHiddenCard)}>
              <div className={styles.previewCardTop}>
                <span className={styles.previewCardLabel}>Installed app icon</span>
                <span className={styles.previewCardMeta}>Mobile &amp; Desktop PWA</span>
              </div>
              <div className={styles.appShowcaseRow}>
                <div className={styles.phoneDockMock}>
                  <span className={cn(styles.phoneAppIcon, logoUploaded && styles.badgeWhite)}>
                    <Mark src={logoSrc} px={60} imgClassName={styles.appIconImg} />
                  </span>
                  <span className={styles.phoneAppLabel}>{shortAppName}</span>
                </div>
                <div className={styles.desktopAppMock}>
                  <span className={cn(styles.desktopAppIcon, logoUploaded && styles.badgeWhite)}>
                    <Mark src={logoSrc} px={44} imgClassName={styles.desktopAppImg} />
                  </span>
                  <div className={styles.desktopAppInfo}>
                    <span className={styles.desktopAppName}>{shopName}</span>
                    <span className={styles.desktopAppSub}>Installed web app</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Browser Tab (Favicon) */}
            <div className={cn(styles.previewCard, mobileTab !== "tab" && styles.mobileHiddenCard)}>
              <div className={styles.previewCardTop}>
                <span className={styles.previewCardLabel}>Browser tab</span>
                <span className={styles.previewCardMeta}>
                  {resolvedTab.source === "uploaded-favicon"
                    ? "Custom favicon"
                    : resolvedTab.source === "auto-logo"
                      ? "Auto from logo"
                      : "Project default"}
                </span>
              </div>
              <div className={styles.browserWindowMock}>
                <div className={styles.browserTabStrip}>
                  <span className={styles.windowDots} aria-hidden>
                    <span className={styles.windowDot} />
                    <span className={styles.windowDot} />
                    <span className={styles.windowDot} />
                  </span>
                  <div className={styles.tabMock}>
                    <span className={cn(styles.tabIconBox, resolvedTab.onWhiteBadge && styles.badgeWhite)}>
                      <Mark
                        src={resolvedTab.src}
                        px={16}
                        imgClassName={styles.tabIconImg}
                      />
                    </span>
                    <span className={styles.tabName}>{shopName}</span>
                  </div>
                </div>
                <div className={styles.browserAddressBar}>
                  <span className={styles.addressPill}>{hostSlug}.in</span>
                </div>
              </div>
            </div>

            {/* 3. Website Header */}
            <div className={cn(styles.previewCard, mobileTab !== "header" && styles.mobileHiddenCard)}>
              <div className={styles.previewCardTop}>
                <span className={styles.previewCardLabel}>Website header</span>
                <span className={styles.previewCardMeta}>Storefront navbar</span>
              </div>
              <div className={styles.headerMock}>
                <div className={styles.headerBrandGroup}>
                  <span className={cn(styles.headerMark, logoUploaded && styles.badgeWhite)}>
                    <Mark src={logoSrc} px={32} imgClassName={styles.headerMarkImg} />
                  </span>
                  <span className={styles.headerShopName}>{shopName}</span>
                </div>
                <div className={styles.headerNavStub} aria-hidden>
                  <span className={styles.headerNavPill}>Shop</span>
                  <span className={styles.headerNavPill}>Cart</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-size checkerboard inspect dialog */}
      <Dialog open={inspectItem !== null} onOpenChange={(open) => !open && setInspectItem(null)}>
        <DialogContent className={styles.inspectDialogMax}>
          <DialogHeader>
            <DialogTitle>{inspectItem?.title ?? "Asset preview"}</DialogTitle>
            <DialogDescription>Transparent areas show as a checkerboard.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {inspectItem && (
              <div className={styles.inspectStage}>
                <Image
                  src={inspectItem.src}
                  alt={inspectItem.title}
                  fill
                  sizes="420px"
                  unoptimized
                  className={styles.inspectImg}
                />
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" className={styles.dialogBtnGap} onClick={() => setInspectItem(null)}>
              <XIcon className={styles.icon14} /> Close
            </Button>
            {inspectItem?.canRemove && (
              <Button
                type="button"
                variant="destructive"
                size="lg"
                className={styles.dialogBtnGap}
                onClick={() => {
                  inspectItem.onRemove()
                  setInspectItem(null)
                }}
              >
                <Trash2Icon className={styles.icon14} /> Remove
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
