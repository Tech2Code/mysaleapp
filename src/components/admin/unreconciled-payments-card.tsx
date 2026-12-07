"use client"

import { AlertTriangleIcon, CheckIcon, ExternalLinkIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import { resolveUnreconciledPayment } from "@/features/orders/unreconciled-actions"
import type { UnreconciledPayment } from "@/features/orders/unreconciled-queries"
import { formatDateTime, formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./unreconciled-payments-card.module.css"

const UNRECONCILED_REASON_TEXT: Record<string, string> = {
  ALREADY_PAID: "A second payment arrived for an order that is already paid.",
  AMOUNT_MISMATCH: "The amount paid does not match the order total.",
  DUPLICATE_REFERENCE: "This payment id is already attached to another order.",
  ORDER_NOT_FOUND: "No order matches this payment.",
  INVALID_REFERENCE: "The payment id looked invalid.",
  GATEWAY_MISMATCH: "The payment was made on a different online checkout session than this order opened.",
}

/** Money the gateway took that no order recorded. The owner refunds it in the gateway dashboard, then marks it handled. */
export function UnreconciledPaymentsCard({ payments }: { payments: UnreconciledPayment[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [target, setTarget] = useState<UnreconciledPayment | null>(null)

  if (payments.length === 0) return null

  const confirm = () => {
    if (!target) return
    const id = target.id
    startTransition(async () => {
      const res = await resolveUnreconciledPayment({ id })
      if (res.ok) {
        toast.success("Marked as handled")
        setTarget(null)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  return (
    <section className={styles.unreconciledCard} aria-labelledby="unreconciled-title" data-slot="unreconciled-payments">
      <h2 id="unreconciled-title" className={styles.cardTitleRow}>
        <AlertTriangleIcon className={styles.cardIcon} aria-hidden="true" />
        {payments.length} online payment{payments.length === 1 ? "" : "s"} need{payments.length === 1 ? "s" : ""} your attention
      </h2>
      <p className={styles.cardHint}>
        The customer was charged but the order could not record it. Refund or match it in your payment gateway dashboard, then mark it handled.
      </p>
      <ul className={styles.paymentList}>
        {payments.map((p) => (
          <li key={p.id} className={styles.paymentRow}>
            <div className={styles.paymentInfo}>
              <span>
                <strong>{p.amount != null ? formatPrice(p.amount) : "Unknown amount"}</strong>
                {p.orderCode ? ` · order ${p.orderCode}` : ""}
              </span>
              <span>{UNRECONCILED_REASON_TEXT[p.reason] ?? p.reason}</span>
              <span className={styles.paymentMeta}>
                Payment id {p.paymentReference} · {p.provider} · {formatDateTime(p.createdAt)}
              </span>
            </div>
            <div className={styles.paymentActions}>
              {p.orderCode && (
                <Link href={`/admin/orders?tab=all&q=${encodeURIComponent(p.orderCode)}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), styles.actionBtn)}>
                  <ExternalLinkIcon className={styles.actionIcon} aria-hidden="true" /> Open order
                </Link>
              )}
              <Button type="button" size="sm" className={styles.actionBtn} onClick={() => setTarget(p)}>
                <CheckIcon className={styles.actionIcon} aria-hidden="true" /> Mark handled
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Mark this payment as handled?"
        description="Only do this after you have refunded or matched the payment in your gateway dashboard. It will disappear from this list."
        confirmLabel="Mark handled"
        pending={pending}
        onConfirm={confirm}
      />
    </section>
  )
}
