"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import type { FieldValues, UseFormReturn } from "react-hook-form"
import {
  changedFields,
  draftKey,
  pickRestorable,
  readStoredDraft,
  removeStoredDraft,
  resumeDrafts,
  sameValues,
  serializeDraft,
  writeStoredDraft,
  type Draft,
} from "@/lib/draft-storage"
import { gcDraftUploads } from "@/lib/draft-uploads"
import { getBrowserSupabase } from "@/lib/supabase/client"

const SAVE_DELAY_MS = 800

type Extras = Draft["extras"]

/**
 * Autosaves a react-hook-form form to localStorage while it has unsaved edits, so a refresh, crash or
 * accidental navigation never loses work. On the next visit `pending` holds the draft: show it with
 * <DraftBanner> and call `restore()` or `discard()`. Call `clear()` after Save / Cancel.
 *
 * Safety: scoped per admin id (the session cookie of the current area), allow-listed `keys` only (never
 * pass secrets), 7-day expiry, type-checked on restore, removed on sign-out (`suspendDrafts`). Only fields that differ from the saved baseline are stored, so restoring never reverts untouched fields to old values. Typing while the restore banner is still open is autosaved under a second key (`:next`) so it survives a refresh too.
 */
export function useFormDraft<T extends FieldValues, V extends FieldValues | undefined>({
  form,
  rootRef,
  scope,
  enabled = true,
  baseline,
  keys,
  extras,
  transform,
  onRestore,
}: {
  form: UseFormReturn<T, unknown, V>
  /** The form's root element (used to skip skeleton copies). */
  rootRef: RefObject<HTMLElement | null>
  /** One draft per scope, e.g. `product:new`, `product:<id>`, `store-settings`. */
  scope: string
  /** False for skeleton/placeholder renders. */
  enabled?: boolean
  /** The saved state the form was built from: restored fields are layered on top, dirty is measured against it. */
  baseline: T
  /** Allow-list of fields that are drafted (no secrets, nothing server-owned). */
  keys: readonly (keyof T & string)[]
  /** Small extra state saved with the draft (read back via `pending.extras`). */
  extras?: Extras
  /** Adjust restored values before they are applied (e.g. keep server-owned numbers from the baseline). */
  transform?: (restored: Partial<T>) => Partial<T>
  onRestore?: (draft: Draft, applied: Partial<T>) => void
}): {
  pending: Draft | null
  savedAt: number | null
  restore: () => void
  /** Removes the pending draft and returns it (so the caller can clean up what it referenced). */
  discard: () => Draft | null
  clear: () => void
  /** `.current` is true while an unsaved draft exists: uploaders must not delete this visit's files. */
  keepUploadsRef: RefObject<boolean>
} {
  const [adminId, setAdminId] = useState<string | null>(null)
  const [pending, setPending] = useState<Draft | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const { isDirty } = form.formState

  const key = enabled && adminId ? draftKey(adminId, scope) : null
  const dirtyRef = useRef(false)
  const everDirtyRef = useRef(false)
  const pausedRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keepUploadsRef = useRef(false)
  const latest = useRef({ keys, extras, key, baseline })

  useEffect(() => {
    dirtyRef.current = isDirty
    keepUploadsRef.current = isDirty && key !== null
    latest.current = { keys, extras, key, baseline }
    pausedRef.current = pending !== null
  })

  // Who is signed in (local session read, no network): drafts are private to that admin.
  useEffect(() => {
    // loading.tsx renders the real form with placeholder data inside <Skeletonize>: never draft that copy.
    if (rootRef.current?.closest("[data-skeleton]")) return
    let cancelled = false
    void getBrowserSupabase()
      ?.auth.getSession()
      .then(({ data }) => {
        if (cancelled) return
        if (data.session) resumeDrafts() // a new admin session: drafts may be written again
        setAdminId(data.session?.user.id ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [rootRef])

  // Look for a draft from an earlier visit once we know whose it is.
  useEffect(() => {
    if (!key) return
    // Re-shown by <Activity> with its edits intact (already flushed by the hide): nothing to restore.
    if (everDirtyRef.current && dirtyRef.current) return
    // A draft typed while an older banner was ignored (":next") is the newer work: it becomes the draft.
    const main = readStoredDraft(key)
    const next = readStoredDraft(`${key}:next`)
    removeStoredDraft(`${key}:next`)
    const draft = next && (!main || next.savedAt >= main.savedAt) ? next : main
    if (!draft) return
    if (draft === next) writeStoredDraft(key, serializeDraft(next.values, next.extras, next.savedAt))
    const restorable = pickRestorable(baseline as Record<string, unknown>, draft.values, keys as readonly string[])
    const snapshot = Object.fromEntries(Object.keys(restorable).map((k) => [k, (baseline as Record<string, unknown>)[k]]))
    if (Object.keys(restorable).length === 0 || sameValues(restorable, snapshot)) {
      removeStoredDraft(key)
      return
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage (external system) after mount
    setPending(draft)
    // only the first lookup per key matters; the baseline changing later must not re-open a decided draft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // Photos left behind by drafts that were typed over, expired or abandoned are removed (see lib/draft-uploads).
  useEffect(() => {
    if (!key) return
    void gcDraftUploads({ liveText: JSON.stringify(form.getValues()) })
  }, [key, form])

  /** True when the draft is safe (written, or nothing to write); false when localStorage refused the write. */
  const persist = useCallback((): boolean => {
    const { keys: k, extras: x, key: mainKey, baseline: base } = latest.current
    if (!mainKey) return true
    // While the restore banner is open the old draft stays untouched; new typing goes to a second slot.
    const storageKey = pausedRef.current ? `${mainKey}:next` : mainKey
    const changed = dirtyRef.current
      ? changedFields(base as Record<string, unknown>, form.getValues() as Record<string, unknown>, k)
      : {}
    if (Object.keys(changed).length === 0) {
      // Back to the saved state: the draft is obsolete (never removed on a fresh mount).
      if (everDirtyRef.current) removeStoredDraft(storageKey)
      return true
    }
    const now = Date.now()
    if (!writeStoredDraft(storageKey, serializeDraft(changed, x ?? {}, now))) return false
    everDirtyRef.current = true
    setSavedAt(now)
    return true
  }, [form])

  useEffect(() => {
    if (!key) return
    const schedule = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(persist, SAVE_DELAY_MS)
    }
    const unsubscribe = form.subscribe({ formState: { values: true, isDirty: true }, callback: schedule })
    const flush = (): boolean => {
      if (timerRef.current) clearTimeout(timerRef.current)
      return persist()
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      // the draft is the safety net: only warn ("Leave site?") when it could not be saved
      if (!flush()) e.preventDefault()
    }
    window.addEventListener("pagehide", flush)
    window.addEventListener("beforeunload", onBeforeUnload)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      unsubscribe()
      window.removeEventListener("pagehide", flush)
      window.removeEventListener("beforeunload", onBeforeUnload)
      document.removeEventListener("visibilitychange", onVisibility)
      flush() // leaving the page/route with unsaved edits keeps them as a draft
    }
  }, [key, form, persist])

  // Removes the stored draft and resets the bookkeeping (no photo cleanup: callers decide what is thrown away).
  const wipe = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    keepUploadsRef.current = false
    everDirtyRef.current = false
    dirtyRef.current = false
    const storageKey = latest.current.key
    if (storageKey) {
      removeStoredDraft(storageKey)
      removeStoredDraft(`${storageKey}:next`)
    }
    setSavedAt(null)
  }, [])

  // After Save or Cancel: photos uploaded in this form that no saved product uses are deleted.
  const clear = useCallback(() => {
    const formText = JSON.stringify(form.getValues())
    wipe()
    void gcDraftUploads({ knownText: formText })
  }, [form, wipe])

  const restore = useCallback(() => {
    if (!pending) return
    const picked = pickRestorable(baseline as Record<string, unknown>, pending.values, keys as readonly string[]) as Partial<T>
    const applied = transform ? transform(picked) : picked
    // keepDefaultValues: the form still measures "dirty" against the saved baseline, so Save lights up.
    form.reset({ ...baseline, ...applied }, { keepDefaultValues: true })
    onRestore?.(pending, applied)
    pausedRef.current = false
    setPending(null)
    // restore replaced whatever was typed meanwhile; the draft slot now follows the restored form
    const { key: storageKey } = latest.current
    if (storageKey) removeStoredDraft(`${storageKey}:next`)
    setTimeout(persist, 0)
  }, [baseline, form, keys, onRestore, pending, persist, transform])

  const discard = useCallback(() => {
    const draft = pending
    wipe()
    pausedRef.current = false
    setPending(null)
    setTimeout(persist, 0) // keep whatever was typed while the banner was open
    // the discarded draft's photos go now, except any that the form (typed meanwhile) still holds
    if (draft) void gcDraftUploads({ liveText: JSON.stringify(form.getValues()), knownText: JSON.stringify(draft.values) })
    return draft
  }, [form, pending, persist, wipe])

  return { pending, savedAt, restore, discard, clear, keepUploadsRef }
}
