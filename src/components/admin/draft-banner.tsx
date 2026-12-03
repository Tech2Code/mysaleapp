"use client"

import { HistoryIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { Button } from "@/components/ui/button"
import styles from "./admin-views.module.css"

/** "Unsaved draft found" prompt shown above an admin form after a refresh / crash / accidental exit. */
export function DraftBanner({
  savedAt,
  warning,
  onRestore,
  onDiscard,
}: {
  savedAt: number
  /** Extra caution, e.g. the saved record changed since the draft was written. */
  warning?: string
  onRestore: () => void
  onDiscard: () => void
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  // A refresh restores the old scroll position, which can leave this banner above the fold: bring it into view.
  useEffect(() => {
    const t = setTimeout(() => rootRef.current?.scrollIntoView({ block: "nearest" }), 400)
    return () => clearTimeout(t)
  }, [])
  const when = new Date(savedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

  return (
    <div ref={rootRef} className={styles.draftBanner} role="status">
      <p className={styles.draftBannerText}>
        <HistoryIcon className={styles.draftBannerIcon} aria-hidden />
        <span>
          <span className={styles.draftBannerTitle}>You have an unsaved draft</span>
          <span className={styles.draftBannerMeta}>Auto-saved in this browser on {when}. Restore it to continue where you left off.</span>
          {warning && <span className={styles.draftBannerWarn}>{warning}</span>}
        </span>
      </p>
      <div className={styles.draftBannerActions}>
        <Button type="button" size="sm" className={styles.draftBannerBtn} onClick={onRestore}>
          <RotateCcwIcon aria-hidden /> Restore draft
        </Button>
        <Button type="button" size="sm" variant="outline" className={styles.draftBannerBtn} onClick={() => setConfirmOpen(true)}>
          <Trash2Icon aria-hidden /> Discard
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Discard this draft?"
        description="Your auto-saved changes will be deleted permanently. This can't be undone."
        confirmLabel="Discard draft"
        destructive
        onConfirm={() => {
          setConfirmOpen(false)
          onDiscard()
        }}
      />
    </div>
  )
}
