"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { FIELD_HEIGHT, FieldShell, describedBy, type FieldSize } from "./field-shell"
import styles from "./form.module.css"

export type FileFieldProps = Omit<React.ComponentProps<"input">, "type" | "size" | "onChange"> & {
  label: string
  hint?: React.ReactNode
  error?: string
  fieldSize?: FieldSize
  onFile: (file: File | null) => void
}

/** Single-file picker (CSV import etc). Label, hint and error wiring match the other form fields. */
export const FileField = React.forwardRef<HTMLInputElement, FileFieldProps>(
  ({ id: idProp, label, hint, error, fieldSize = "md", onFile, className, ...props }, ref) => {
    const autoId = React.useId()
    const id = idProp ?? autoId
    return (
      <FieldShell id={id} label={label} hint={hint} error={error}>
        <input
          ref={ref}
          id={id}
          type="file"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy(id, error, hint)}
          className={cn(styles.fileInput, FIELD_HEIGHT[fieldSize], className)}
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          {...props}
        />
      </FieldShell>
    )
  }
)
FileField.displayName = "FileField"
