import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { formatDateTime } from "@/lib/format"
import { getServerSupabase } from "@/lib/supabase/server"
import { ORDER_STATUSES, STATUS_META, type OrderStatus } from "@/features/orders/types"

type AuditEntry = {
  actorId: string
  action: string
  targetType: "order" | "product" | "category" | "settings" | "store" | "promo_code" | "account"
  targetId?: string | null
  metadata?: Record<string, unknown>
}

/**
 * Best-effort append-only admin audit log. Never throws so a logging hiccup
 * cannot abort an already-committed admin operation (a failed insert is logged to the server console).
 */
export async function logAdminAction(supabase: SupabaseClient, entry: AuditEntry): Promise<void> {
  try {
    const { error } = await supabase.from("admin_audit_logs").insert({
      actor_id: entry.actorId,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      metadata: entry.metadata ?? {},
    })
    if (error) console.error(`[audit] could not record ${entry.action} for ${entry.targetId ?? "-"}: ${error.message}`)
  } catch (e) {
    console.error(`[audit] could not record ${entry.action}: ${e instanceof Error ? e.message : "unknown error"}`)
  }
}

/** One line of an order's "Status revert log" (oldest first). */
export type RevertLogEntry = { timestamp: string; transition: string; reason: string }

const statusLabel = (s: unknown): string => (ORDER_STATUSES.includes(s as OrderStatus) ? STATUS_META[s as OrderStatus].label : String(s ?? "?"))

/** The order's status reverts, read from the audit log (admin-only by RLS). Older reverts still sit in the private note. */
export async function getOrderRevertHistory(orderId: string): Promise<RevertLogEntry[]> {
  const supabase = await getServerSupabase()
  const { data, error } = await supabase
    .from("admin_audit_logs")
    .select("created_at, metadata")
    .eq("action", "order.status_revert")
    .eq("target_type", "order")
    .eq("target_id", orderId)
    .order("created_at", { ascending: true })
    .limit(100)
  if (error || !data) return []
  return data.map((r: { created_at: string; metadata: { from?: unknown; to?: unknown; reason?: unknown } | null }) => ({
    timestamp: formatDateTime(r.created_at),
    transition: `${statusLabel(r.metadata?.from)} → ${statusLabel(r.metadata?.to)}`,
    reason: typeof r.metadata?.reason === "string" ? r.metadata.reason : "",
  }))
}
