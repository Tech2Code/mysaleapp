"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { CheckCircle2Icon, CheckIcon, ClockIcon, Loader2Icon, LockIcon, PencilIcon, XCircleIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { usePincodeLookup } from "@/components/shared/use-pincode-lookup"
import { FormSelectField, TextAreaField, TextField } from "@/components/form"
import { joinCityState, splitCityState, STATE_OPTIONS, type IndianState } from "@/features/location/states"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { listMyAddresses } from "@/features/addresses/actions"
import type { Address } from "@/features/addresses/types"
import { cn } from "@/lib/utils"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { ADDRESS_CHANGE_REQUEST_LIMIT, type AddressChangeRequest } from "@/features/orders/address-change"
import { requestAddressChange, updateOrderDelivery, withdrawAddressChange } from "@/features/orders/actions"
import { checkoutSchema, type CheckoutInput } from "@/features/orders/schema"
import type { DeliveryDetails, OrderStatus } from "@/features/orders/types"
import { formatDateTime, normalizeIndianPhone } from "@/lib/format"
import { LIMITS } from "@/lib/validation"
import { useBlockWhile } from "@/components/shared/busy-overlay"
import { useToastAfter } from "@/hooks/use-toast-after"
import styles from "./order-status.module.css"

function deliveryStatusFootnote(editable: boolean, requestable: boolean, status?: OrderStatus): { text: string; locked: boolean } | null {
  if (editable) {
    return { text: "You can change these details until your order is confirmed.", locked: false }
  }
  if (requestable) {
    return { text: "Your order is confirmed. To change the address, send a request: the shop approves it before packing.", locked: false }
  }
  switch (status) {
    case "cancelled":
      return null
    case "delivered":
      return { text: "This order was delivered to this address.", locked: false }
    case "shipped":
      return { text: "Your order is on its way to this address, so delivery details can no longer be changed.", locked: true }
    case "packed":
      return { text: "Your order is packed for dispatch, so the address is locked. Message us on WhatsApp urgently if something is wrong.", locked: true }
    default:
      return { text: "The address can no longer be changed here. Message us on WhatsApp if something is wrong.", locked: true }
  }
}

/**
 * Delivery address of an order. While pending the customer edits it here directly; once confirmed
 * they can only send a change request that the admin approves (`requestable`); from packed it is locked.
 * Either way they can fill the form from one of their saved addresses.
 */
export function DeliveryEditor({
  orderCode,
  delivery,
  editable,
  requestable = false,
  request = null,
  requestHref,
  requestsUsed = 0,
  whatsappHref,
  status,
  phoneLast4,
  onChanged,
}: {
  orderCode: string
  delivery: DeliveryDetails
  editable: boolean
  /** Confirmed order of a signed-in owner: the form sends a request instead of saving. */
  requestable?: boolean
  /** The order's latest address change request (open, or the last decision). */
  request?: AddressChangeRequest | null
  /** Where an owner can send a change request when this screen can't (the track page links to My orders). */
  requestHref?: string
  /** Requests this order has already had (any outcome); at ADDRESS_CHANGE_REQUEST_LIMIT the button is replaced by a WhatsApp link. */
  requestsUsed?: number
  /** WhatsApp link to ask the shop when the request limit is reached. */
  whatsappHref?: string
  status?: OrderStatus
  /** Needed for guests (from the track page). Signed-in owners don't need it. */
  phoneLast4?: string
  /** Called after saving, with the (possibly new) last 4 digits of the phone. Defaults to refreshing the page. */
  onChanged?: (newPhoneLast4: string) => void | Promise<unknown>
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  /** The signed-in owner's saved addresses (loaded when the dialog opens); empty for guests. */
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([])
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  useBlockWhile(pending)
  const later = useToastAfter(pending)

  const initialSplit = splitCityState(delivery.city)
  const form = useForm<CheckoutInput>({
    resolver: zodResolver(checkoutSchema),
    values: {
      name: delivery.name,
      phone: delivery.phone,
      address: delivery.address,
      ...initialSplit,
      pincode: delivery.pincode,
      note: delivery.note ?? "",
    },
  })
  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return
    setOpen(nextOpen)
    if (!nextOpen) {
      const split = splitCityState(delivery.city)
      area.prime(delivery.pincode, split.city, split.state)
      form.reset({
        name: delivery.name,
        phone: delivery.phone,
        address: delivery.address,
        ...split,
        pincode: delivery.pincode,
        note: delivery.note ?? "",
      })
    }
  }
  const { errors } = form.formState
  const [nameVal, phoneVal, addressVal, cityVal, stateVal, pincodeVal, noteVal] = useWatch({
    control: form.control,
    name: ["name", "phone", "address", "city", "state", "pincode", "note"],
  })

  const normalizedPhone = normalizeIndianPhone(phoneVal ?? "") ?? (phoneVal ?? "").trim()
  const initialPhone = normalizeIndianPhone(delivery.phone) ?? delivery.phone.trim()
  const hasChanges =
    (nameVal ?? "").trim() !== delivery.name.trim() ||
    normalizedPhone !== initialPhone ||
    (addressVal ?? "").trim() !== delivery.address.trim() ||
    joinCityState((cityVal ?? "").trim(), stateVal ?? initialSplit.state) !== delivery.city.trim() ||
    (pincodeVal ?? "").trim() !== delivery.pincode.trim() ||
    (noteVal ?? "").trim() !== (delivery.note ?? "").trim()

  const area = usePincodeLookup({
    pincode: pincodeVal ?? "",
    getCity: () => form.getValues("city"),
    setCity: (city) => form.setValue("city", city, { shouldValidate: true, shouldDirty: true }),
    getState: () => form.getValues("state"),
    setState: (state) => form.setValue("state", state as IndianState, { shouldValidate: true, shouldDirty: true }),
  })

  const openDialog = () => {
    setOpen(true)
    // Fresh each time so an address saved since the last open shows up. Guests get [] (no session).
    listMyAddresses()
      .then(setSavedAddresses)
      .catch(() => setSavedAddresses([]))
  }

  /** Fills the form from a saved address; the note stays as the customer wrote it for this order. */
  const pickSaved = (a: Address) => {
    const split = splitCityState(a.city)
    area.prime(a.pincode, split.city, split.state)
    form.reset({
      name: a.fullName,
      phone: a.phone,
      address: a.address,
      ...split,
      pincode: a.pincode,
      note: form.getValues("note"),
    })
  }

  const currentCity = joinCityState((cityVal ?? "").trim(), stateVal ?? initialSplit.state)
  const pickedSavedId = savedAddresses.find(
    (a) =>
      a.fullName.trim() === (nameVal ?? "").trim() &&
      (normalizeIndianPhone(a.phone) ?? a.phone.trim()) === normalizedPhone &&
      a.address.trim() === (addressVal ?? "").trim() &&
      a.city.trim() === currentCity &&
      a.pincode.trim() === (pincodeVal ?? "").trim()
  )?.id

  const onSubmit = form.handleSubmit((values) => {
    if (!hasChanges) return
    if (area.error) {
      form.setError("pincode", { message: area.error })
      return
    }
    if (!editable) {
      startTransition(async () => {
        const res = await requestAddressChange({ code: orderCode, customer: values })
        if (!res.ok) {
          for (const [field, messages] of Object.entries(res.fieldErrors ?? {})) {
            if (messages?.[0] && field in values) form.setError(field as keyof CheckoutInput, { message: messages[0] })
          }
          toast.error(res.error)
          return
        }
        later(() => {
          setOpen(false)
          toast.success("Request sent. The shop will review it before packing.")
        })
        router.refresh()
      })
      return
    }
    startTransition(async () => {
      const res = await updateOrderDelivery({
        code: orderCode,
        phoneLast4,
        phone: delivery.phone,
        customer: values,
      })
      if (!res.ok) {
        for (const [field, messages] of Object.entries(res.fieldErrors ?? {})) {
          if (messages?.[0] && field in values) form.setError(field as keyof CheckoutInput, { message: messages[0] })
        }
        toast.error(res.error)
        return
      }
      later(() => {
        setOpen(false)
        toast.success("Delivery details updated")
      })
      if (onChanged) await onChanged(res.data.phoneLast4)
      else router.refresh()
    })
  })

  const openRequest = request?.status === "requested" ? request : null
  const approvedRequest = request?.status === "approved" && status !== "cancelled" ? request : null
  const rejectedRequest = request?.status === "rejected" && requestable ? request : null
  const requestsLeft = Math.max(0, ADDRESS_CHANGE_REQUEST_LIMIT - requestsUsed)
  const limitReached = requestable && !openRequest && requestsLeft === 0
  const canOpen = editable || (requestable && !openRequest && !limitReached)
  const footnote = deliveryStatusFootnote(editable, requestable, status)

  const withdraw = () => {
    if (!openRequest) return
    startTransition(async () => {
      const res = await withdrawAddressChange({ requestId: openRequest.id })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setWithdrawOpen(false)
      toast.success("Request withdrawn")
      router.refresh()
    })
  }

  return (
    <section aria-labelledby="delivery-title" className={styles.deliverySectionCard}>
      <div className={styles.deliveryTopRow}>
        <h3 id="delivery-title" className={styles.deliveryHeading}>
          Delivery address
        </h3>
        {canOpen && (
          <Button variant="outline" size="sm" className={styles.editBtn} onClick={openDialog}>
            <PencilIcon /> {editable ? "Edit" : "Request change"}
          </Button>
        )}
      </div>

      <p className={styles.recipientLine}>
        {delivery.name} · +91 {delivery.phone}
      </p>
      <p className={styles.addressLine}>
        {delivery.address}, {delivery.city} - {delivery.pincode}
      </p>
      {delivery.note && <p className={styles.noteLine}>Note: {delivery.note}</p>}

      {openRequest && (
        <div className={styles.requestPanel} role="status">
          <p className={styles.requestPanelTitle}>
            <ClockIcon className={styles.requestPanelIcon} aria-hidden="true" /> Address change requested
          </p>
          <p className={styles.requestPanelText}>
            {openRequest.name} · +91 {openRequest.phone}
          </p>
          <p className={styles.requestPanelText}>
            {openRequest.address}, {openRequest.city} - {openRequest.pincode}
          </p>
          <p className={styles.requestPanelHint}>Waiting for the shop to approve. Your current address above stays valid until then.</p>
          <Button type="button" variant="outline" size="sm" className={styles.editBtn} disabled={pending} onClick={() => setWithdrawOpen(true)}>
            <XIcon /> Withdraw request
          </Button>
          <ConfirmDialog
            open={withdrawOpen}
            onOpenChange={setWithdrawOpen}
            title="Withdraw address change request?"
            description="Your order keeps its current delivery address."
            confirmLabel="Withdraw"
            cancelLabel="Keep request"
            pending={pending}
            onConfirm={withdraw}
          />
        </div>
      )}
      {approvedRequest && (
        <div className={cn(styles.requestNotice, styles.requestNoticeApproved)} role="status">
          <CheckCircle2Icon className={styles.requestNoticeIcon} aria-hidden="true" />
          <div className={styles.requestNoticeBody}>
            <p className={styles.requestNoticeTitle}>Address change approved</p>
            {approvedRequest.decidedAt && <p className={styles.requestNoticeMeta}>{formatDateTime(approvedRequest.decidedAt)}</p>}
            <p className={styles.requestNoticeHint}>We will deliver to the address above.</p>
          </div>
        </div>
      )}
      {rejectedRequest && (
        <div className={cn(styles.requestNotice, styles.requestNoticeRejected)} role="status">
          <XCircleIcon className={styles.requestNoticeIcon} aria-hidden="true" />
          <div className={styles.requestNoticeBody}>
            <p className={styles.requestNoticeTitle}>Address change not approved</p>
            {rejectedRequest.decidedAt && <p className={styles.requestNoticeMeta}>{formatDateTime(rejectedRequest.decidedAt)}</p>}
            {rejectedRequest.adminNote && <p className={styles.requestNoticeReason}>{rejectedRequest.adminNote}</p>}
            <p className={styles.requestNoticeHint}>Your order will be delivered to the address above.</p>
          </div>
        </div>
      )}

      {footnote && !openRequest && !limitReached && (
        <p className={styles.footnoteRow}>
          {footnote.locked && <LockIcon className={styles.lockSvg} />}
          <span>
            {footnote.text}
            {requestable && requestsUsed > 0 && ` (${requestsLeft} of ${ADDRESS_CHANGE_REQUEST_LIMIT} requests left)`}
          </span>
        </p>
      )}
      {limitReached && (
        <p className={styles.footnoteRow}>
          <LockIcon className={styles.lockSvg} />
          <span>
            You have used all {ADDRESS_CHANGE_REQUEST_LIMIT} address change requests for this order.
            {whatsappHref && (
              <>
                {" "}
                <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className={styles.signInInlineLink}>
                  Message us on WhatsApp
                </a>{" "}
                if the address still needs changing.
              </>
            )}
          </span>
        </p>
      )}
      {requestHref && status === "confirmed" && !requestable && (
        <p className={styles.footnoteRow}>
          <Link href={requestHref} className={styles.signInInlineLink}>
            Open this order in My orders to request an address change
          </Link>
        </p>
      )}

      {(editable || requestable) && (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogContent mobileFullScreen className={styles.deliveryDialogMax}>
            <form onSubmit={onSubmit} noValidate className={styles.deliveryEditForm}>
              <DialogHeader>
                <DialogTitle>{editable ? "Edit delivery details" : "Request an address change"}</DialogTitle>
                <DialogDescription>
                  {editable
                    ? `Order ${orderCode}. You can change this until we confirm the order.`
                    : `Order ${orderCode}. Your current address stays until the shop approves the change.`}
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                {savedAddresses.length > 0 && (
                  <div role="group" aria-labelledby="saved-addresses-title" className={styles.savedPicker}>
                    <p id="saved-addresses-title" className={styles.savedPickerTitle}>
                      Deliver to a saved address
                    </p>
                    {savedAddresses.map((a) => {
                      const active = a.id === pickedSavedId
                      return (
                        <button
                          key={a.id}
                          type="button"
                          aria-pressed={active}
                          disabled={pending}
                          onClick={() => pickSaved(a)}
                          className={cn(styles.savedOption, active && styles.savedOptionActive)}
                        >
                          <span className={styles.savedRadioDot} aria-hidden="true">
                            {active && <CheckIcon className={styles.savedRadioCheck} />}
                          </span>
                          <span className={styles.savedTextCol}>
                            <span className={styles.savedHeading}>
                              {a.label} · {a.fullName}
                              {a.isDefault && <span className={styles.savedDefaultTag}>Default</span>}
                            </span>
                            <span className={styles.savedSub}>
                              {a.address}, {a.city} - {a.pincode}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                    <p className={styles.savedPickerHint}>Or edit the details below.</p>
                  </div>
                )}
                <TextField label="Full name" kind="personName" autoComplete="name" error={errors.name?.message} {...form.register("name")} />
                <TextField
                  label="Mobile number" kind="phone"
                  type="tel"
                  inputMode="tel"
                  leading="+91"
                  autoComplete="tel"
                  error={errors.phone?.message}
                  {...form.register("phone")}
                />
                <TextAreaField label="Full address" maxLength={LIMITS.address.max} rows={3} error={errors.address?.message} {...form.register("address")} />
                <div className={styles.deliveryCityGrid}>
                  <TextField
                    label="Pincode" kind="pincode"
                    inputMode="numeric"
                    maxLength={6}
                    hint={area.hint}
                    error={errors.pincode?.message || area.error}
                    {...form.register("pincode")}
                  />
                  <TextField label="City / District" kind="city" error={errors.city?.message} {...form.register("city")} />
                  <FormSelectField control={form.control} name="state" label="State" placeholder="Select state" options={STATE_OPTIONS} containerClassName={styles.stateSpanFull} />
                </div>
                <TextAreaField label="Note (optional)" maxLength={LIMITS.note.max} rows={2} error={errors.note?.message} {...form.register("note")} />
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => handleOpenChange(false)} className={styles.dialogPillBtn}>
                  <XIcon className={styles.btnIcon} /> Cancel
                </Button>
                <Button type="submit" size="lg" disabled={pending || !hasChanges} className={styles.dialogPillBtn}>
                  {pending ? <Loader2Icon className={styles.spinIcon} /> : <CheckIcon className={styles.btnIcon} />} {editable ? "Save changes" : "Send request"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
