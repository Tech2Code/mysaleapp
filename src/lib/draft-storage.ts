/**
 * Pure helpers for admin form drafts (autosave in this browser's localStorage).
 * Nothing here touches React; `hooks/use-form-draft.ts` wires it to react-hook-form.
 * Drafts are per admin id and scope, expire after 7 days and never hold secrets
 * (callers pass an explicit allow-list of field keys).
 */

export const DRAFT_PREFIX = "kk-draft:v1:"
export const DRAFT_VERSION = 1
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** A draft larger than this is ignored (the form never legitimately gets close). */
export const DRAFT_MAX_BYTES = 400_000

export type Draft<T extends Record<string, unknown> = Record<string, unknown>> = {
  v: number
  savedAt: number
  values: Partial<T>
  /** Small non-form state (e.g. slugTouched, the baseline's updatedAt). */
  extras: Record<string, string | number | boolean | null>
}

export function draftKey(adminId: string, scope: string): string {
  return `${DRAFT_PREFIX}${adminId}:${scope}`
}

export function serializeDraft(
  values: Record<string, unknown>,
  extras: Draft["extras"],
  now: number,
): string {
  const draft: Draft = { v: DRAFT_VERSION, savedAt: now, values, extras }
  return JSON.stringify(draft)
}

/** Returns null for anything that is not a fresh, well-formed draft of the current version. */
export function parseDraft(raw: string | null, now: number): Draft | null {
  if (!raw || raw.length > DRAFT_MAX_BYTES) return null
  try {
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== "object") return null
    const d = data as Partial<Draft>
    if (d.v !== DRAFT_VERSION || typeof d.savedAt !== "number") return null
    if (d.savedAt > now + 60_000 || now - d.savedAt > DRAFT_TTL_MS) return null
    if (!d.values || typeof d.values !== "object" || Array.isArray(d.values)) return null
    const extras = d.extras && typeof d.extras === "object" && !Array.isArray(d.extras) ? d.extras : {}
    return { v: d.v, savedAt: d.savedAt, values: d.values as Record<string, unknown>, extras }
  } catch {
    return null
  }
}

const isNumeric = (v: unknown) => typeof v === "number" || typeof v === "string"

// number and string count as one kind: untouched form inputs hold strings ("599") while the saved record holds numbers (499); zod parses both on Save.
function sameKind(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
  if (a === null || b === null) return a === b
  if (isNumeric(a) && isNumeric(b)) return true
  return typeof a === typeof b
}

/**
 * Keeps only allow-listed keys whose type matches the baseline's (so tampered or outdated JSON can't
 * put a string where a number belongs). Field-level rules still run on Save (zod).
 */
export function pickRestorable<T extends Record<string, unknown>>(
  baseline: T,
  draftValues: Record<string, unknown>,
  keys: readonly (keyof T & string)[],
): Partial<T> {
  const out: Partial<T> = {}
  for (const key of keys) {
    if (!(key in draftValues)) continue
    const value = draftValues[key]
    if (value === undefined || !sameKind(baseline[key], value)) continue
    out[key] = value as T[typeof key]
  }
  return out
}

const asText = (_: string, v: unknown) => (typeof v === "number" ? String(v) : v)

/** True when two form values hold the same data ("599" equals 599). */
export function sameValues(a: unknown, b: unknown): boolean {
  return JSON.stringify(a, asText) === JSON.stringify(b, asText)
}

/** Only the allow-listed keys whose value differs from the saved baseline: a draft never carries untouched fields. */
export function changedFields(
  baseline: Record<string, unknown>,
  values: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => !sameValues(baseline[k], values[k])).map((k) => [k, values[k]]))
}

let draftsSuspended = false
/** Sign-out: wipe every draft and refuse writes until the next admin session starts (a form unmounting later must not re-save). */
export function suspendDrafts(): void {
  draftsSuspended = true
  clearAllDrafts()
}
export function resumeDrafts(): void {
  draftsSuspended = false
}

/** Only https image URLs, max `max`, all strings. */
export function cleanImageUrls(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((u): u is string => typeof u === "string" && u.startsWith("https://")).slice(0, max)
}

// ---- localStorage access (every call is guarded: private mode / quota / SSR) ----

export function readStoredDraft(key: string, now = Date.now()): Draft | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(key)
    const draft = parseDraft(raw, now)
    if (raw && !draft) window.localStorage.removeItem(key)
    return draft
  } catch {
    return null
  }
}

export function writeStoredDraft(key: string, json: string): boolean {
  if (typeof window === "undefined" || draftsSuspended) return false
  try {
    window.localStorage.setItem(key, json)
    return true
  } catch {
    return false
  }
}

export function removeStoredDraft(key: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(key)
  } catch {
    /* storage unavailable: nothing to remove */
  }
}

/** Wipes every draft in this browser (sign-out). */
export function clearAllDrafts(): void {
  if (typeof window === "undefined") return
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k?.startsWith(DRAFT_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => window.localStorage.removeItem(k))
  } catch {
    /* storage unavailable: nothing to wipe */
  }
}
