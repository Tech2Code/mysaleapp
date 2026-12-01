import "server-only"
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

/** Only the columns that changed: a missing key is left untouched in the database. */
export type ProfileFields = { full_name?: string | null; phone?: string | null }

/**
 * Saves the signed-in user's own `profiles` row (name, phone).
 *
 * Never use `.upsert()` for this: PostgREST lists `id` in the ON CONFLICT ... SET clause and
 * `authenticated` only has column-level UPDATE on (full_name, phone, avatar_url) since
 * migration 0061, so an upsert is denied with "permission denied for table profiles".
 * Update first; insert only when the row does not exist yet.
 */
export async function saveProfileFields(
  supabase: SupabaseClient,
  userId: string,
  fields: ProfileFields
): Promise<PostgrestError | null> {
  if (Object.keys(fields).length === 0) return null
  const updated = await supabase.from("profiles").update(fields).eq("id", userId).select("id")
  if (updated.error) return updated.error
  if ((updated.data?.length ?? 0) > 0) return null
  return (await supabase.from("profiles").insert({ id: userId, ...fields })).error
}
