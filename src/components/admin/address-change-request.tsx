"use client"

import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, Loader2Icon, XIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { TextAreaField } from "@/components/form"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { WhatsAppIcon } from "@/components/store/brand-icons"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { AddressChangeRequest } from "@/features/orders/address-change"
import { decideAddressChange } from "@/features/orders/admin-actions"
import { buildAddressChangeDecisionMessage, whatsappLink } from "@/features/orders/whatsapp"
import { useStoreSettings } from "@/components/store/store-settings-provider"
import type { OrderStatus } from "@/features/orders/types"
import { formatDateTime } from "@/lib/format"
import { LIMITS } from "@/lib/validation"
import { cn } from "@/lib/utils"
import styles from "./address-change-request.module.css"

type Current = { name: string; phone: string; address: string; city: string; pincode: string; note: string | null }

function Line({ changed, children }: { changed: boolean; children: string }) {
  return <p className={cn(styles.compareLine, changed && styles.compareLineChanged)}>{children}</p>
}

/**
 * A customer's open request to change the address of a confirmed order: current vs requested side by side,
 * then Approve (applies it) or Reject (reason required, the customer sees it). The order can't be marked packed
 * until this is decided (DB trigger, migration 0084).
 */
export function AddressChangeRequestPanel({
  request,
  current,
  orderStatus,
}: {
  request: AddressChangeRequest
  current: Current
  orderStatus: OrderStatus
}) {
  const [pending, startTransition] = useTransition()
  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [note, setNote] = useState("")
  const [noteError, setNoteError] = useState<string | null>(null)
  const canApprove = orderStatus === "confirmed"

  const run = (approve: boolean) => {
    startTransition(async () => {
      const res = await decideAddressChange({ requestId: request.id, approve, note: approve ? undefined : note.trim() })
      if (!res.ok) {
        if (res.fieldErrors?.note?.[0]) setNoteError(res.fieldErrors.note[0])
        toast.error(res.error)
        return
      }
      setApproveOpen(false)
      setRejectOpen(false)
      toast.success(approve ? "Address updated" : "Request rejected")
    })
  }

  const onReject = () => {
    if (note.trim().length < 2) {
      setNoteError("Write a reason the customer will see")
      return
    }
    setNoteError(null)
    run(false)
  }

  return (
    <div className={styles.requestBody}>
      <p className={styles.requestIntro}>The customer asked to change the delivery address. Nothing changes until you approve.</p>
      <div className={styles.compareGrid}>
        <div className={styles.compareBox}>
          <p className={styles.compareLabel}>Current</p>
          <Line changed={false}>{current.name}</Line>
          <Line changed={false}>{`+91 ${current.phone}`}</Line>
          <Line changed={false}>{current.address}</Line>
          <Line changed={false}>{`${current.city} - ${current.pincode}`}</Line>
          {current.note && <Line changed={false}>{`Note: ${current.note}`}</Line>}
        </div>
        <div className={cn(styles.compareBox, styles.compareBoxNew)}>
          <p className={styles.compareLabel}>Requested</p>
          <Line changed={request.name !== current.name}>{request.name}</Line>
          <Line changed={request.phone !== current.phone}>{`+91 ${request.phone}`}</Line>
          <Line changed={request.address !== current.address}>{request.address}</Line>
          <Line changed={request.city !== current.city || request.pincode !== current.pincode}>{`${request.city} - ${request.pincode}`}</Line>
          {request.note && <Line changed={request.note !== current.note}>{`Note: ${request.note}`}</Line>}
        </div>
      </div>
      <p className={styles.requestMeta}>Requested {formatDateTime(request.createdAt)}</p>
      <p className={styles.requestWarn}>
        <AlertTriangleIcon className={styles.warnIcon} aria-hidden="true" />
        <span>Check the parcel label before approving. This order can&apos;t be marked packed until you decide.</span>
      </p>
      {!canApprove && <p className={styles.requestWarn}>The order is no longer confirmed, so this can only be rejected.</p>}
      <div className={styles.btnRow}>
        <Button type="button" size="sm" className={styles.pillBtn} disabled={pending || !canApprove} onClick={() => setApproveOpen(true)}>
          <CheckIcon className={styles.btnIcon} /> Approve
        </Button>
        <Button type="button" size="sm" variant="outline" className={styles.pillBtn} disabled={pending} onClick={() => setRejectOpen(true)}>
          <XIcon className={styles.btnIcon} /> Reject
        </Button>
      </div>

      <ConfirmDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        title="Approve address change?"
        description="The order's delivery address is replaced with the requested one."
        confirmLabel="Approve"
        pending={pending}
        onConfirm={() => run(true)}
      />

      <Dialog
        open={rejectOpen}
        onOpenChange={(next) => {
          if (pending) return
          setRejectOpen(next)
          if (!next) {
            setNote("")
            setNoteError(null)
          }
        }}
      >
        <DialogContent className={styles.rejectDialogMax}>
          <DialogHeader>
            <DialogTitle>Reject address change</DialogTitle>
            <DialogDescription>The customer keeps the current address and sees your reason.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <TextAreaField label="Reason" rows={3} maxLength={LIMITS.decisionNote.max} value={note} onChange={(e) => setNote(e.target.value)} error={noteError ?? undefined} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" className={styles.pillBtn} disabled={pending} onClick={() => setRejectOpen(false)}>
              <XIcon className={styles.btnIcon} /> Cancel
            </Button>
            <Button type="button" size="lg" className={styles.pillBtn} disabled={pending} onClick={onReject}>
              {pending ? <Loader2Icon className={styles.spinIcon} /> : <XIcon className={styles.btnIcon} />} Reject request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** How many decided requests show before "Show older". */
const HISTORY_PREVIEW = 2

const HISTORY_LABEL: Record<Exclude<AddressChangeRequest["status"], "requested">, string> = {
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn by customer",
}

/**
 * The decided address change requests of an order, newest first, so the admin can always see that the address was
 * changed after confirmation (and what it was changed to). The latest approved/rejected one has a WhatsApp button to tell the customer.
 */
export function AddressChangeHistory({
  changes,
  orderCode,
  customerName,
  phone,
}: {
  changes: AddressChangeRequest[]
  orderCode: string
  customerName: string
  phone: string
}) {
  const shop = useStoreSettings()
  const [expanded, setExpanded] = useState(false)
  const decided = changes.filter((c): c is AddressChangeRequest & { status: Exclude<AddressChangeRequest["status"], "requested"> } => c.status !== "requested")
  if (decided.length === 0) return null
  const notifiable = decided.find((c) => c.status !== "withdrawn")
  const older = decided.length - HISTORY_PREVIEW
  const visible = expanded ? decided : decided.slice(0, HISTORY_PREVIEW)

  return (
    <div className={styles.historyWrap}>
      <ul id="address-change-history" className={cn(styles.historyList, expanded && older > 0 && styles.historyListScroll)}>
        {visible.map((c) => {
          const fullAddress = `${c.address}, ${c.city} - ${c.pincode}`
          return (
            <li key={c.id} className={styles.historyItem}>
              <div className={styles.historyHead}>
                <span
                  className={cn(
                    styles.historyBadge,
                    c.status === "approved" && styles.historyBadgeApproved,
                    c.status === "rejected" && styles.historyBadgeRejected
                  )}
                >
                  {c.status === "approved" ? (
                    <CheckIcon className={styles.historyBadgeIcon} aria-hidden="true" />
                  ) : (
                    <XIcon className={styles.historyBadgeIcon} aria-hidden="true" />
                  )}
                  {HISTORY_LABEL[c.status]}
                </span>
                <span className={styles.historyDate}>{formatDateTime(c.decidedAt ?? c.createdAt)}</span>
              </div>
              <p className={styles.historyText}>
                {c.status === "approved" ? "Changed to: " : "Asked for: "}
                {c.name} · +91 {c.phone}, {fullAddress}
              </p>
              {c.adminNote && <p className={styles.historyReason}>Reason: {c.adminNote}</p>}
              {c === notifiable && (
                <a
                  href={whatsappLink(
                    `91${phone}`,
                    buildAddressChangeDecisionMessage(shop, {
                      orderCode,
                      customerName,
                      approved: c.status === "approved",
                      address: `${c.name}, ${fullAddress}`,
                      note: c.adminNote,
                    })
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "whatsapp", size: "sm" }), styles.historyNotify)}
                >
                  <WhatsAppIcon className={styles.notifyIcon} /> Tell customer on WhatsApp
                </a>
              )}
            </li>
          )
        })}
      </ul>
      {older > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.historyToggle}
          aria-expanded={expanded}
          aria-controls="address-change-history"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <ChevronUpIcon className={styles.btnIcon} /> : <ChevronDownIcon className={styles.btnIcon} />}
          {expanded ? "Show less" : `Show ${older} older ${older === 1 ? "change" : "changes"}`}
        </Button>
      )}
    </div>
  )
}
