import "server-only"
import { getServerSupabase } from "@/lib/supabase/server"

export type UnreconciledPayment = {
  id: string
  createdAt: string
  provider: string
  reason: string
  orderCode: string | null
  paymentReference: string
  amount: number | null
}

type Row = { id: string; created_at: string; provider: string; reason: string; order_code: string | null; payment_reference: string; amount: number | string | null }

/** Open payments the webhook could not attach to an order (admin-only by RLS; a failure shows nothing rather than breaking the dashboard). */
export async function getOpenUnreconciledPayments(): Promise<UnreconciledPayment[]> {
  try {
    const supabase = await getServerSupabase()
    const { data, error } = await supabase
      .from("unreconciled_payments")
      .select("id, created_at, provider, reason, order_code, payment_reference, amount")
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(20)
      .returns<Row[]>()
    if (error || !data) return []
    return data.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      provider: r.provider,
      reason: r.reason,
      orderCode: r.order_code,
      paymentReference: r.payment_reference,
      amount: r.amount == null ? null : Number(r.amount),
    }))
  } catch {
    return []
  }
}
