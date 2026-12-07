"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { assertAdmin } from "@/features/auth/guards"
import { logAdminAction } from "@/features/security/audit"
import { fail, type ActionResult } from "@/lib/action-result"
import { getServerSupabase } from "@/lib/supabase/server"

const resolveSchema = z.object({ id: z.uuid() })

/** The admin refunded or reconciled the payment by hand: take it off the dashboard list. */
export async function resolveUnreconciledPayment(input: unknown): Promise<ActionResult> {
  const auth = await assertAdmin()
  if (!auth.ok) return fail(auth.error)
  const parsed = resolveSchema.safeParse(input)
  if (!parsed.success) return fail("Could not find that payment.")

  const supabase = await getServerSupabase()
  const { error } = await supabase.rpc("resolve_unreconciled_payment", { p_id: parsed.data.id, p_note: null })
  if (error) return fail(error.message.includes("NOT_FOUND") ? "This payment was already marked as handled." : "Could not update the payment. Please try again.")
  await logAdminAction(supabase, {
    actorId: auth.user.id,
    action: "payment.unreconciled_resolved",
    targetType: "order",
    targetId: null,
    metadata: { unreconciledId: parsed.data.id },
  })
  revalidatePath("/admin")
  return { ok: true, data: undefined }
}
