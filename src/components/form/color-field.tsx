"use client"

import { useId, type ChangeEvent } from "react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { describedBy, descriptionId, FieldShell, FIELD_HEIGHT, type FieldSize } from "./field-shell"
import styles from "./form.module.css"

export type ColorFieldProps = {
  label: string
  /** Hex text exactly as typed (may be invalid while editing). */
  value: string
  onValueChange: (value: string) => void
  /** A valid "#rrggbb" for the native swatch (it cannot show an invalid value). */
  swatchValue: string
  error?: string
  hint?: string
  placeholder?: string
  id?: string
  fieldSize?: FieldSize
}

/** Native colour swatch + hex text input pair with label, error and ARIA wiring. */
export function ColorField({ label, value, onValueChange, swatchValue, error, hint, placeholder, id: idProp, fieldSize = "lg" }: ColorFieldProps) {
  const autoId = useId()
  const id = idProp ?? autoId
  const describedById = describedBy(id, error, hint)
  const handle = (e: ChangeEvent<HTMLInputElement>) => onValueChange(e.target.value)
  return (
    <FieldShell id={id} label={label} error={error} hint={hint}>
      <div className={styles.colorRow}>
        <input
          type="color"
          aria-label={`Pick ${label} color`}
          aria-describedby={error ? descriptionId(id) : undefined}
          className={cn(styles.colorSwatch, FIELD_HEIGHT[fieldSize])}
          value={swatchValue}
          onChange={handle}
        />
        <Input
          id={id}
          type="text"
          maxLength={7}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={handle}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedById}
          className={cn(FIELD_HEIGHT[fieldSize], styles.colorHexInput)}
        />
      </div>
    </FieldShell>
  )
}
