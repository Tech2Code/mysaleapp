"use client"

import { ArrowLeftIcon, ArrowRightIcon, ImagePlusIcon, Loader2Icon, Trash2Icon, XIcon } from "lucide-react"
import Image from "next/image"
import { useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BRAND_LOGO_FOLDER } from "@/features/settings/logo"
import { registerUpload } from "@/lib/draft-uploads"
import { getBrowserSupabase } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import styles from "./admin-views.module.css"

const BUCKET = "product-images"
const MAX_IMAGES = 8
const MAX_INPUT_BYTES = 25 * 1024 * 1024 // refuse huge originals before compressing in the browser
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/avif"]
const UNDO_MS = 6000 // how long "Undo" is offered after removing an image

/**
 * Compresses photos in the browser (→ WebP, max 1600px, ~400KB) and uploads
 * them straight to Supabase Storage. Storage policies only allow admins to write.
 * The first image is used as the cover photo.
 */
export function ImageUploader({
  value,
  onChange,
  onUploadingChange,
  savedRef,
  keepUploadsRef,
  logo = false,
  noun = "logo",
  hint,
}: {
  /** Single brand-logo mode: one image, 512px, stored under `brand/` (not tracked by the product-photo draft housekeeping). */
  logo?: boolean
  /** What the single image is called in labels ("logo" or "favicon"). */
  noun?: string
  /** Replaces the default helper text under the uploader. */
  hint?: string
  value: string[]
  /** Accepts a new list, or an updater that receives the CURRENT list (uploads finish later than they start). */
  onChange: (urls: string[] | ((current: string[]) => string[])) => void
  /** True while photos are still uploading (the form must not be saved yet: they would be lost). */
  onUploadingChange?: (busy: boolean) => void
  /** Set to true by the parent form right before saving so newly uploaded files are kept when leaving the page. */
  savedRef?: React.RefObject<boolean>
  /** True while an unsaved draft references this visit's uploads: leaving must not delete them (the draft restores them). */
  keepUploadsRef?: React.RefObject<boolean>
}) {
  const maxImages = logo ? 1 : MAX_IMAGES
  const inputId = useId()
  const [uploading, setUploading] = useState(0)
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const deleteTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const label = logo ? noun : "photo"
  const mountedRef = useRef(true)
  const sessionPaths = useRef<Map<string, string>>(new Map())
  const latestValueRef = useRef<string[]>(value)

  useEffect(() => {
    latestValueRef.current = value
  }, [value])

  useEffect(() => {
    mountedRef.current = true
    const sessionMap = sessionPaths.current
    const timers = deleteTimers.current
    const saved = savedRef
    const keep = keepUploadsRef
    return () => {
      mountedRef.current = false
      timers.forEach((t) => clearTimeout(t)) // the cleanup below deletes whatever is still unused
      timers.clear()
      if (sessionMap.size === 0) return
      if (logo) {
        // Brand files are never deleted from the browser: a hidden <Activity> or a backgrounded phone tab would otherwise delete a file
        // the form still points at. saveStoreSettings() removes replaced files and prunes orphans on the server.
        sessionMap.clear()
        return
      }
      if (!saved?.current && keep?.current) {
        sessionMap.clear() // a draft owns these files now; the form removes them on Discard / Save
      } else if (!saved?.current) {
        // Leaving or hiding (<Activity>) without saving: remove all newly uploaded files from this visit
        const paths = Array.from(sessionMap.values())
        sessionMap.clear()
        void getBrowserSupabase()?.storage.from(BUCKET).remove(paths)
      } else {
        // Saved: keep uploaded files that are in the final saved value; remove any that were discarded before saving
        const keptUrls = new Set(latestValueRef.current)
        const discardedPaths: string[] = []
        for (const [url, path] of sessionMap.entries()) {
          if (!keptUrls.has(url)) discardedPaths.push(path)
        }
        sessionMap.clear()
        if (discardedPaths.length > 0) {
          void getBrowserSupabase()?.storage.from(BUCKET).remove(discardedPaths)
        }
      }
    }
  }, [savedRef, keepUploadsRef, logo])

  useEffect(() => {
    onUploadingChange?.(uploading > 0)
  }, [uploading, onUploadingChange])

  const upload = async (files: FileList | null) => {
    const supabase = getBrowserSupabase()
    if (!files?.length || !supabase) return

    const room = maxImages - latestValueRef.current.length
    const all = Array.from(files)
    const withinSize = all.filter((f) => f.size <= MAX_INPUT_BYTES)
    if (withinSize.length < all.length) toast.warning("Photos over 25 MB were skipped.")
    const validType = withinSize.filter((f) => ACCEPTED.includes(f.type))
    const picked = validType.slice(0, Math.max(0, room))
    if (picked.length < withinSize.length) {
      toast.warning(logo ? `Only one JPG, PNG, WebP or AVIF ${noun}.` : `Only JPG, PNG, WebP or AVIF photos, up to ${MAX_IMAGES} per product.`)
    }
    if (picked.length === 0) return

    setUploading((n) => n + picked.length)
    const urls: string[] = []
    for (const file of picked) {
      try {
        const { default: imageCompression } = await import("browser-image-compression")
        const compressed = await imageCompression(file, {
          maxWidthOrHeight: logo ? 512 : 1600,
          maxSizeMB: logo ? 0.2 : 0.4,
          fileType: "image/webp",
          useWebWorker: false, // the worker would load its library from a CDN; a 1600px photo compresses fast enough on the main thread
        })
        const form = new FormData()
        form.append("folder", logo ? BRAND_LOGO_FOLDER : "products")
        form.append("file", new File([compressed], "upload.webp", { type: "image/webp" }))
        const res = await fetch("/admin/upload", { method: "POST", body: form })
        const body = (await res.json().catch(() => null)) as { ok?: boolean; path?: string; publicUrl?: string; error?: string } | null
        if (!res.ok || !body?.ok || !body.path || !body.publicUrl) {
          throw new Error(body?.error || "Could not upload image.")
        }
        const { path, publicUrl } = body
        if (!mountedRef.current) {
          void supabase.storage.from(BUCKET).remove([path])
          return
        }
        sessionPaths.current.set(publicUrl, path)
        if (!logo) registerUpload(publicUrl, path) // lets the draft housekeeping find it if the form is abandoned
        urls.push(publicUrl)
      } catch (err) {
        // Show the real reason (e.g. "Bucket not found", RLS denial) so setup problems are obvious.
        const reason = err instanceof Error ? err.message : "unknown error"
        toast.error(`Couldn't upload ${file.name}: ${reason}`)
      } finally {
        if (mountedRef.current) setUploading((n) => Math.max(0, n - 1))
      }
    }
    if (mountedRef.current && urls.length) {
      onChange((current) => [...current, ...urls].slice(0, maxImages))
      toast.success(logo ? `${noun[0].toUpperCase()}${noun.slice(1)} uploaded`  : `${urls.length} photo${urls.length === 1 ? "" : "s"} uploaded`, {
        description: logo ? "Check the preview, then click Save settings to apply it." : "Save the product to keep them.",
      })
    }
  }

  const removeImage = (url: string, index: number) => {
    onChange((current) => current.filter((u) => u !== url))
    // A photo uploaded in this visit is deleted from storage only after the Undo window; brand files never (see the unmount note above).
    const sessionPath = sessionPaths.current.get(url)
    if (sessionPath && !logo) {
      deleteTimers.current.set(
        url,
        setTimeout(() => {
          deleteTimers.current.delete(url)
          sessionPaths.current.delete(url)
          void getBrowserSupabase()?.storage.from(BUCKET).remove([sessionPath])
        }, UNDO_MS + 500)
      )
    }
    toast(`${label[0].toUpperCase()}${label.slice(1)} removed`, {
      description: "Not saved yet.",
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => {
          clearTimeout(deleteTimers.current.get(url))
          deleteTimers.current.delete(url)
          onChange((current) => (current.includes(url) || current.length >= maxImages ? current : [...current.slice(0, index), url, ...current.slice(index)]))
        },
      },
    })
  }

  const move = (from: number, to: number) => {
    onChange((current) => {
      if (from < 0 || to < 0 || from >= current.length || to >= current.length) return current
      const next = [...current]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }

  return (
    <div className={styles.uploaderRoot}>
      <div className={styles.photoGrid}>
        {value.map((url, i) => (
          <div key={`${url}-${i}`} className={styles.photoItem}>
            <button
              type="button"
              className={styles.photoOpen}
              onClick={() => setPreviewIndex(i)}
              aria-label={logo ? `Preview ${noun}` : `Preview photo ${i + 1}`}
              title="Click to preview"
            >
              {url.startsWith("data:") ? (
                <span className={styles.photoPlaceholder} />
              ) : (
                <Image src={url} alt="" fill sizes="160px" className={cn(styles.photoImg, logo && styles.photoImgContain)} />
              )}
            </button>
            {i === 0 && !logo && (
              <span className={styles.coverBadge}>
                Cover
              </span>
            )}
            <button
              type="button"
              onClick={() => removeImage(url, i)}
              className={styles.photoRemoveBtn}
              aria-label={logo ? `Remove ${noun}` : `Remove photo ${i + 1}`}
              title={logo ? `Remove ${noun}` : "Remove photo"}
            >
              <Trash2Icon className={styles.iconSm} />
            </button>
            {!logo && (
              <div className={styles.photoControls}>
                <button
                  type="button"
                  onClick={() => move(i, i - 1)}
                  disabled={i === 0}
                  className={styles.photoMoveBtn}
                  aria-label={`Move photo ${i + 1} left`}
                >
                  <ArrowLeftIcon className={styles.iconSm} />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, i + 1)}
                  disabled={i === value.length - 1}
                  className={styles.photoMoveBtn}
                  aria-label={`Move photo ${i + 1} right`}
                >
                  <ArrowRightIcon className={styles.iconSm} />
                </button>
              </div>
            )}
          </div>
        ))}

        {value.length < maxImages && (
          <label
            htmlFor={inputId}
            className={cn(styles.uploadDropzone, uploading > 0 && styles.uploadDropzoneBusy)}
          >
            {uploading > 0 ? <Loader2Icon className={cn(styles.uploadIcon, styles.spinIcon)} /> : <ImagePlusIcon className={styles.uploadIcon} />}
            <span className={styles.uploadLabel}>{uploading > 0 ? `Uploading ${uploading}…` : logo ? `Upload ${noun}` : "Add photos"}</span>
            <input
              id={inputId}
              type="file"
              accept={ACCEPTED.join(",")}
              multiple={!logo}
              disabled={uploading > 0}
              className={styles.srOnly}
              onChange={(e) => {
                void upload(e.target.files)
                e.target.value = ""
              }}
            />
          </label>
        )}
      </div>
      <p className={styles.uploaderHint}>
        {hint ?? (logo
          ? "Square PNG with a transparent or white background works best (at least 512×512). Used for the browser tab icon, home-screen app icon, share image and header."
          : "Square or portrait photos look best. Images are compressed automatically. First photo is the cover.")}
      </p>

      <Dialog open={previewIndex !== null && previewIndex < value.length} onOpenChange={(open) => !open && setPreviewIndex(null)}>
        <DialogContent className={styles.previewDialogMax}>
          <DialogHeader>
            <DialogTitle>{logo ? `${noun[0].toUpperCase()}${noun.slice(1)} preview` : `Photo ${(previewIndex ?? 0) + 1} of ${value.length}`}</DialogTitle>
            <DialogDescription>{logo ? "Transparent areas show as a checkerboard." : previewIndex === 0 ? "This is the cover photo." : "Customers can zoom into every photo."}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {previewIndex !== null && value[previewIndex] && !value[previewIndex].startsWith("data:") && (
              <div className={styles.previewStage}>
                <Image src={value[previewIndex]} alt={logo ? `Shop ${noun}` : `Product photo ${previewIndex + 1}`} fill sizes="480px" className={styles.previewImg} />
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" className={styles.pillBtnGap} onClick={() => setPreviewIndex(null)}>
              <XIcon className={styles.iconSm} /> Close
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="lg"
              className={styles.pillBtnGap}
              onClick={() => {
                if (previewIndex !== null && value[previewIndex]) removeImage(value[previewIndex], previewIndex)
                setPreviewIndex(null)
              }}
            >
              <Trash2Icon className={styles.iconSm} /> Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
