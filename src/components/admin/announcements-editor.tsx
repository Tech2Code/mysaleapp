"use client"

import { MegaphoneIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { Controller, useFieldArray, useWatch, type Control, type FieldErrors } from "react-hook-form"
import { SwitchField, TextAreaField } from "@/components/form"
import { Button } from "@/components/ui/button"
import {
  ANNOUNCEMENT_PAGES,
  ANNOUNCEMENT_PAGE_IDS,
  DEFAULT_ANNOUNCEMENT_PAGES,
  MAX_ANNOUNCEMENTS,
  type AnnouncementPage,
} from "@/features/settings/announcement"
import type { StoreSettingsInput } from "@/features/settings/schema"
import { LIMITS } from "@/lib/validation"
import { cn } from "@/lib/utils"
import styles from "./announcements-editor.module.css"

const PAGE_LABEL = Object.fromEntries(ANNOUNCEMENT_PAGES.map((p) => [p.id, p.label])) as Record<AnnouncementPage, string>
const PAGE_SHORT: Record<AnnouncementPage, string> = { home: "Home", products: "Products", info: "Info pages", account: "Account", checkout: "Cart & checkout" }

/**
 * Banner messages, each with its own text, on/off switch and pages. On a page the first switched-on message that
 * includes it is shown, so the order of the cards is the priority.
 */
export function AnnouncementsEditor({ control, errors }: { control: Control<StoreSettingsInput>; errors: FieldErrors<StoreSettingsInput> }) {
  const { fields, append, remove } = useFieldArray({ control, name: "announcements" })
  const items = useWatch({ control, name: "announcements" })
  const atLimit = fields.length >= MAX_ANNOUNCEMENTS

  return (
    <div className={styles.editor}>
      {fields.length === 0 ? (
        <div className={styles.emptyState}>
          <MegaphoneIcon className={styles.emptyIcon} aria-hidden />
          <p className={styles.emptyTitle}>No announcement yet</p>
          <p className={styles.emptyText}>Add a short message for the top of your store, like a sale or a delivery notice. You can show different messages on different pages.</p>
        </div>
      ) : (
        <ol className={styles.list}>
          {fields.map((field, i) => {
            const current = items?.[i]
            const earlier = (items ?? []).slice(0, i).filter((x) => x.enabled)
            // Pages where an earlier switched-on message already wins over this one.
            const covered = current?.enabled ? (current.pages ?? []).filter((p) => earlier.some((x) => x.pages.includes(p))) : []
            const itemErrors = errors.announcements?.[i]
            return (
              <li key={field.id} className={cn(styles.item, current && !current.enabled && styles.itemOff)}>
                <div className={styles.itemHead}>
                  <span className={styles.itemTitle}>Message {i + 1}</span>
                  <Controller
                    control={control}
                    name={`announcements.${i}.enabled`}
                    render={({ field: f }) => <SwitchField label="On" checked={Boolean(f.value)} onCheckedChange={f.onChange} className={styles.itemSwitch} />}
                  />
                  <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} aria-label={`Remove message ${i + 1}`} className={styles.removeBtn}>
                    <Trash2Icon aria-hidden />
                  </Button>
                </div>
                <Controller
                  control={control}
                  name={`announcements.${i}.text`}
                  render={({ field: f }) => (
                    <TextAreaField
                      label="Message"
                      rows={2}
                      maxLength={LIMITS.announcement.max}
                      placeholder="e.g. Diwali sale: free delivery on all orders"
                      hint={`${f.value.length}/${LIMITS.announcement.max}`}
                      error={itemErrors?.text?.message}
                      name={f.name}
                      ref={f.ref}
                      value={f.value}
                      onChange={f.onChange}
                      onBlur={f.onBlur}
                    />
                  )}
                />
                <Controller
                  control={control}
                  name={`announcements.${i}.pages`}
                  render={({ field: f }) => (
                    <fieldset className={styles.pages}>
                      <legend className={styles.pagesLegend}>Show it on</legend>
                      <div className={styles.chips}>
                        {ANNOUNCEMENT_PAGE_IDS.map((id) => {
                          const on = f.value.includes(id)
                          return (
                            <button
                              key={id}
                              type="button"
                              aria-pressed={on}
                              title={PAGE_LABEL[id]}
                              onClick={() => f.onChange(ANNOUNCEMENT_PAGE_IDS.filter((p) => (p === id ? !on : f.value.includes(p))))}
                              className={cn(styles.chip, on && styles.chipOn)}
                            >
                              {PAGE_SHORT[id]}
                            </button>
                          )
                        })}
                      </div>
                      {itemErrors?.pages?.message && (
                        <p role="alert" className={styles.pagesError}>
                          {itemErrors.pages.message}
                        </p>
                      )}
                      {covered.length > 0 && (
                        <p className={styles.overlapNote}>
                          On {covered.map((p) => PAGE_SHORT[p]).join(", ")} a message above is shown instead of this one.
                        </p>
                      )}
                    </fieldset>
                  )}
                />
              </li>
            )
          })}
        </ol>
      )}
      <div className={styles.footerRow}>
        <Button
          type="button"
          variant="outline"
          disabled={atLimit}
          onClick={() => append({ id: crypto.randomUUID(), text: "", pages: [...DEFAULT_ANNOUNCEMENT_PAGES], enabled: true })}
          className={styles.addBtn}
        >
          <PlusIcon aria-hidden /> Add a message
        </Button>
        <p className={styles.footerHint}>
          {atLimit ? `You can have up to ${MAX_ANNOUNCEMENTS} messages.` : "Each page shows one message: the first one that is on and includes it. Visitors can close it."}
        </p>
      </div>
    </div>
  )
}
