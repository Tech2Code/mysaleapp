"use client"

import { DownloadIcon, Loader2Icon, UploadIcon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { FileField } from "@/components/form"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { importProducts, type ImportRowError } from "@/features/products/actions"
import {
  IMPORT_BATCH_SIZE,
  IMPORT_MAX_ROWS,
  IMPORT_REQUIRED_COLUMNS,
  IMPORT_TEMPLATE_CSV,
  csvToRecords,
  type ImportRecord,
} from "@/features/products/import-csv"
import viewStyles from "./admin-views.module.css"
import styles from "./product-import-dialog.module.css"

const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_ERRORS_SHOWN = 50

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([IMPORT_TEMPLATE_CSV], { type: "text/csv" }))
  const a = document.createElement("a")
  a.href = url
  a.download = "products-import-template.csv"
  a.click()
  URL.revokeObjectURL(url)
}

/** Bulk-add products from a CSV. Every row lands as an inactive draft; bad rows are listed, never dropped silently. */
export function ProductImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const [records, setRecords] = useState<ImportRecord[]>([])
  const [fileError, setFileError] = useState<string>()
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const [created, setCreated] = useState(0)
  const [errors, setErrors] = useState<ImportRowError[]>([])
  const [finished, setFinished] = useState(false)
  const [fileKey, setFileKey] = useState(0)

  const reset = () => {
    setRecords([])
    setFileError(undefined)
    setDone(0)
    setCreated(0)
    setErrors([])
    setFinished(false)
    setFileKey((k) => k + 1)
  }
  const close = () => {
    if (running) return
    onOpenChange(false)
    reset()
  }

  const onFile = async (file: File | null) => {
    setFinished(false)
    setErrors([])
    setRecords([])
    setFileError(undefined)
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setFileError("File is larger than 5 MB. Split it into smaller files.")
    const parsed = csvToRecords(await file.text())
    if (parsed.missing.length > 0) return setFileError(`Missing column${parsed.missing.length > 1 ? "s" : ""}: ${parsed.missing.join(", ")}`)
    if (parsed.records.length === 0) return setFileError("No product rows found.")
    if (parsed.records.length > IMPORT_MAX_ROWS) return setFileError(`At most ${IMPORT_MAX_ROWS} rows per file.`)
    setRecords(parsed.records)
  }

  const start = async () => {
    setRunning(true)
    setDone(0)
    setCreated(0)
    setErrors([])
    let createdTotal = 0
    const allErrors: ImportRowError[] = []
    for (let i = 0; i < records.length; i += IMPORT_BATCH_SIZE) {
      const batch = records.slice(i, i + IMPORT_BATCH_SIZE)
      const res = await importProducts(batch, i + 1)
      if (!res.ok) {
        toast.error(`${res.error} Stopped at row ${i + 1}. Rows before it were imported.`)
        break
      }
      createdTotal += res.data.created
      allErrors.push(...res.data.errors)
      setDone(Math.min(i + batch.length, records.length))
      setCreated(createdTotal)
      setErrors([...allErrors])
    }
    setRunning(false)
    setFinished(true)
    setRecords([])
    setFileKey((k) => k + 1)
    if (createdTotal > 0) {
      toast.success(`${createdTotal} product${createdTotal === 1 ? "" : "s"} added as drafts${allErrors.length ? `, ${allErrors.length} skipped` : ""}.`)
      router.refresh()
    } else if (allErrors.length > 0) toast.error("No products were imported. Check the error list.")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent mobileFullScreen className={viewStyles.dialogLgMax}>
        <DialogHeader showCloseButton={!running}>
          <DialogTitle>Import products from CSV</DialogTitle>
          <DialogDescription>
            Every row is added as a hidden draft with an auto-generated URL and SEO title/description. Review, add photos, then switch it on.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className={viewStyles.dialogBodySpace4}>
          <div className={styles.templateRow}>
            <p className={styles.note}>
              Required columns: <strong>{IMPORT_REQUIRED_COLUMNS.join(", ")}</strong>. Use <code>|</code> between multiple highlights. Photos must already be uploaded to the store;
              leave <code>image_urls</code> empty and add photos in the product form.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={downloadTemplate} className={styles.pillBtn}>
              <DownloadIcon className={styles.btnIcon} /> Template
            </Button>
          </div>
          <FileField
            key={fileKey}
            label="CSV file"
            accept=".csv,text/csv"
            disabled={running}
            error={fileError}
            hint={records.length > 0 ? `${records.length} row${records.length === 1 ? "" : "s"} ready to import` : `Up to ${IMPORT_MAX_ROWS} rows, 5 MB`}
            onFile={onFile}
          />
          {(running || finished) && (
            <div className={styles.progress} role="status" aria-live="polite">
              {running ? `Importing… ${done} of ${records.length}` : `Done: ${created} added, ${errors.length} skipped`}
            </div>
          )}
          {errors.length > 0 && (
            <div className={styles.errorBox}>
              <p className={styles.errorTitle}>Skipped rows (fix these in your sheet and import them again)</p>
              <ul className={styles.errorList}>
                {errors.slice(0, MAX_ERRORS_SHOWN).map((e) => (
                  <li key={`${e.row}-${e.message}`}>
                    Row {e.row}: {e.message}
                  </li>
                ))}
              </ul>
              {errors.length > MAX_ERRORS_SHOWN && <p className={styles.note}>…and {errors.length - MAX_ERRORS_SHOWN} more.</p>}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={running} className={styles.pillBtn}>
            <XIcon className={styles.btnIcon} /> Close
          </Button>
          <Button type="button" onClick={start} disabled={running || records.length === 0} className={styles.pillBtn}>
            {running ? <Loader2Icon className={styles.spin} /> : <UploadIcon className={styles.btnIcon} />}
            {running ? "Importing…" : `Import ${records.length || ""} products`.replace("  ", " ")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
