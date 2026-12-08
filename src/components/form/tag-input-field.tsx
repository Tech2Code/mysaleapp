"use client"

import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import styles from "./form.module.css"

export type TagInputFieldProps = {
  /** Accessible name of the typing box (the chips are visible text). */
  label: string
  values: string[]
  /** Text currently typed but not yet turned into a chip (controlled). */
  draft: string
  onDraftChange: (value: string) => void
  /** Called with the typed text on Enter, comma or blur; the caller validates and adds the chip. */
  onCommit: (raw: string) => void
  onRemove: (value: string) => void
  placeholder?: string
  className?: string
}

/** Chip/tag input: type a value, press Enter or comma and it becomes a removable chip. */
export function TagInputField({ label, values, draft, onDraftChange, onCommit, onRemove, placeholder, className }: TagInputFieldProps) {
  return (
    <div className={cn(styles.tagInputWrap, className)}>
      {values.map((val) => (
        <span key={val} className={styles.tagChip}>
          <span>{val}</span>
          <button type="button" aria-label={`Remove ${val}`} onClick={() => onRemove(val)} className={styles.tagChipRemove}>
            <XIcon className={styles.tagChipIcon} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault()
            onCommit(draft)
          }
        }}
        onBlur={() => {
          if (draft.trim()) onCommit(draft)
        }}
        className={styles.tagInputControl}
      />
    </div>
  )
}
