import { DRAFT_PREFIX } from "@/lib/draft-storage"
import { getBrowserSupabase } from "@/lib/supabase/client"

/**
 * Housekeeping for photos uploaded while filling a product form. Every upload is written to a small
 * registry; `gcDraftUploads` later deletes the ones nothing uses any more (draft discarded, typed over,
 * expired, form cancelled, signed out). A photo is deleted ONLY when all of these hold:
 *   - no draft in this browser mentions it, and the open form does not hold it,
 *   - it is older than the grace period (an upload another tab is still saving is safe) unless the caller
 *     says it belongs to the draft being discarded,
 *   - no product in the database lists it (checked live; if that check fails nothing is deleted).
 */

const REGISTRY_KEY = "kk-draft-uploads:v1"
const BUCKET = "product-images"
const MAX_ENTRIES = 200
export const UPLOAD_GRACE_MS = 30_000

export type UploadEntry = { path: string; url: string; at: number }

export function parseRegistry(raw: string | null): UploadEntry[] {
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    return data.filter(
      (e): e is UploadEntry =>
        !!e && typeof e.path === "string" && typeof e.url === "string" && typeof e.at === "number" && /^products\/[0-9a-f-]{36}\.webp$/i.test(e.path),
    )
  } catch {
    return []
  }
}

/**
 * Splits entries into `garbage` (safe to try deleting) and `keep`.
 * `referencedText` is every place that may still use a photo (drafts, the open form) as plain text.
 * `knownPaths` belong to a draft/form being thrown away right now, so the grace period does not apply to them.
 */
export function pickGarbage(
  entries: readonly UploadEntry[],
  referencedText: string,
  now: number,
  knownPaths: readonly string[] = [],
): { garbage: UploadEntry[]; keep: UploadEntry[] } {
  const garbage: UploadEntry[] = []
  const keep: UploadEntry[] = []
  for (const e of entries) {
    if (referencedText.includes(e.path)) keep.push(e)
    else if (knownPaths.includes(e.path) || now - e.at > UPLOAD_GRACE_MS) garbage.push(e)
    else keep.push(e)
  }
  return { garbage, keep }
}

function readRegistry(): UploadEntry[] {
  try {
    return parseRegistry(window.localStorage.getItem(REGISTRY_KEY))
  } catch {
    return []
  }
}

function writeRegistry(entries: UploadEntry[]): void {
  try {
    window.localStorage.setItem(REGISTRY_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)))
  } catch {
    /* storage unavailable or full: the photo just won't be tracked */
  }
}

/** Called by the uploader right after a photo reaches storage. */
export function registerUpload(url: string, path: string): void {
  if (typeof window === "undefined") return
  writeRegistry([...readRegistry().filter((e) => e.path !== path), { path, url, at: Date.now() }])
}

function allDraftsText(): string {
  const parts: string[] = []
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k?.startsWith(DRAFT_PREFIX)) parts.push(window.localStorage.getItem(k) ?? "")
    }
  } catch {
    /* unreadable storage: treated as "no drafts", the database check below still protects saved photos */
  }
  return parts.join("\n")
}

let running = false

/**
 * @param liveText what the open form holds right now (JSON of its values): those photos are never deleted.
 * @param knownText the draft/form being discarded: its photos are cleaned immediately, without the grace wait.
 */
export async function gcDraftUploads({ liveText = "", knownText = "" }: { liveText?: string; knownText?: string } = {}): Promise<void> {
  if (typeof window === "undefined" || running) return
  const entries = readRegistry()
  if (entries.length === 0) return
  running = true
  try {
    const known = entries.filter((e) => knownText.includes(e.path)).map((e) => e.path)
    const { garbage } = pickGarbage(entries, `${liveText}\n${allDraftsText()}`, Date.now(), known)
    if (garbage.length === 0) return
    const supabase = getBrowserSupabase()
    if (!supabase) return
    const { data, error } = await supabase.from("products").select("images").overlaps("images", garbage.map((g) => g.url))
    if (error) return // cannot prove they are unused: delete nothing
    const used = new Set((data ?? []).flatMap((r: { images: string[] | null }) => r.images ?? []))
    const doomed = garbage.filter((g) => !used.has(g.url))
    if (doomed.length > 0) {
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(doomed.map((d) => d.path))
      if (removeError) return // keep the registry entries so the next run retries
    }
    const done = new Set(garbage.map((g) => g.path)) // deleted, or in use by a saved product: either way no longer ours
    writeRegistry(readRegistry().filter((e) => !done.has(e.path)))
  } finally {
    running = false
  }
}
