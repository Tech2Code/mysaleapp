"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { CalendarPlusIcon, CheckIcon, EyeIcon, Loader2Icon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { DateField, FormSelectField, SwitchField, TextField } from "@/components/form"
import { useBlockWhile } from "@/components/shared/busy-overlay"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { createPromoCode, extendPromoCode, updatePromoCode } from "@/features/settings/actions"
import { daysUntil, expiryNote, extendPresets, promoLifecycle } from "@/features/settings/promo-expiry"
import { createPromoCodeSchema, editPromoCodeFormSchema, type CreatePromoCodeInput, type CreatePromoCodeValues } from "@/features/settings/schema"
import type { PromoCode } from "@/features/settings/types"
import { useToastAfter } from "@/hooks/use-toast-after"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import viewStyles from "./admin-views.module.css"
import styles from "./promo-code-dialogs.module.css"

const DISCOUNT_TYPE_OPTIONS = [
  { value: "percent", label: "Percentage off (%)" },
  { value: "flat", label: "Flat discount (₹)" },
]

const EMPTY_VALUES: CreatePromoCodeInput = {
  code: "",
  description: "",
  discountType: "percent",
  discountValue: 10,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  maxUses: null,
  expiresAt: null,
  isPublic: false,
}

const longDate = (iso: string) => formatDate(`${iso}T00:00:00+05:30`)

function valuesOf(promo: PromoCode): CreatePromoCodeInput {
  return {
    code: promo.code,
    description: promo.description ?? "",
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    minOrderAmount: promo.minOrderAmount,
    maxDiscountAmount: promo.maxDiscountAmount,
    maxUses: promo.maxUses,
    expiresAt: promo.expiresAt,
    isPublic: promo.isPublic,
  }
}

type FormDialogProps = {
  /** Pass a promo to edit it; leave out to create a new one. */
  promo?: PromoCode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** India date, set after mount (never read the clock while rendering). */
  today: string | undefined
}

/** One dialog for creating and editing a promo code (the code itself is fixed once created). */
export function PromoFormDialog({ promo, open, onOpenChange, today }: FormDialogProps) {
  const router = useRouter()
  const editing = Boolean(promo)
  const [pending, startTransition] = useTransition()
  useBlockWhile(pending)
  const later = useToastAfter(pending)

  const form = useForm<CreatePromoCodeInput, unknown, CreatePromoCodeValues>({
    // Editing keeps an expired date valid so the other fields can still be changed; the server checks a NEW date.
    resolver: zodResolver(editing ? editPromoCodeFormSchema : createPromoCodeSchema) as never,
    defaultValues: promo ? valuesOf(promo) : EMPTY_VALUES,
  })
  const { errors } = form.formState
  const discountType = useWatch({ control: form.control, name: "discountType" })
  const expiresAtVal = useWatch({ control: form.control, name: "expiresAt" })
  const isPublic = useWatch({ control: form.control, name: "isPublic" })

  const close = () => {
    onOpenChange(false)
    form.reset(promo ? valuesOf(promo) : EMPTY_VALUES)
    form.clearErrors()
  }

  const onSubmit = form.handleSubmit((values) => {
    startTransition(async () => {
      const res = promo ? await updatePromoCode({ ...values, id: promo.id }) : await createPromoCode(values)
      if (!res.ok) {
        toast.error(res.error)
        for (const [field, messages] of Object.entries(res.fieldErrors ?? {})) {
          if (messages?.[0] && field in values) form.setError(field as keyof CreatePromoCodeInput, { message: messages[0] })
        }
        return
      }
      later(() => {
        onOpenChange(false)
        form.reset(promo ? { ...values, maxDiscountAmount: values.discountType === "flat" ? null : values.maxDiscountAmount } : EMPTY_VALUES)
        toast.success(promo ? `Promo code ${promo.code} updated.` : `Promo code ${values.code} created.`)
      })
      router.refresh()
    })
  })

  const wasExpired = Boolean(promo?.expiresAt && today && promo.expiresAt < today)

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : !pending && close())}>
      <DialogContent mobileFullScreen className={viewStyles.dialogLgMax}>
        <DialogHeader showCloseButton={!pending}>
          <DialogTitle>{promo ? `Edit ${promo.code}` : "Create promo code"}</DialogTitle>
          <DialogDescription>
            {promo
              ? "Changes apply to new orders straight away. Orders already placed keep the discount they got."
              : "Customers can apply this code at checkout. You can disable or delete it anytime."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className={viewStyles.dialogForm}>
          <DialogBody className={viewStyles.dialogBodySpace4}>
            <div className={viewStyles.dialogTwoCol}>
              <TextField
                label="Promo code"
                fieldSize="md"
                placeholder="e.g. WELCOME10"
                maxLength={24}
                autoCapitalize="characters"
                autoComplete="off"
                className={viewStyles.monoUpperInput}
                hint={editing ? "The code can't be changed. Create a new one instead." : "3–24 letters, numbers, - or _"}
                error={errors.code?.message}
                readOnly={editing}
                disabled={editing}
                {...form.register("code")}
              />
              <FormSelectField control={form.control} name="discountType" label="Discount type" fieldSize="md" options={DISCOUNT_TYPE_OPTIONS} />
            </div>

            <div className={viewStyles.dialogTwoCol}>
              <TextField
                label={discountType === "percent" ? "Discount percentage (%)" : "Flat discount amount (₹)"}
                kind="money"
                fieldSize="md"
                inputMode="decimal"
                leading={discountType === "flat" ? "₹" : undefined}
                placeholder={discountType === "percent" ? "10" : "100"}
                hint={discountType === "percent" ? "Between 1% and 90%" : "Amount subtracted from items total"}
                error={errors.discountValue?.message}
                {...form.register("discountValue")}
              />
              <TextField
                label="Minimum order amount (₹)"
                kind="money"
                fieldSize="md"
                inputMode="decimal"
                leading="₹"
                placeholder="499"
                hint="0 = works on any order amount"
                error={errors.minOrderAmount?.message}
                {...form.register("minOrderAmount")}
              />
            </div>

            <div className={viewStyles.dialogTwoCol}>
              {discountType === "percent" && (
                <TextField
                  label="Max discount cap (optional)"
                  kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  placeholder="e.g. 250"
                  hint="Leave blank for no cap"
                  error={errors.maxDiscountAmount?.message}
                  {...form.register("maxDiscountAmount")}
                />
              )}
              <TextField
                label="Total usage limit (optional)"
                kind="digits"
                fieldSize="md"
                inputMode="numeric"
                placeholder="e.g. 100"
                hint={promo ? `Used ${promo.usedCount} times so far. Leave blank for unlimited.` : "Leave blank for unlimited uses"}
                error={errors.maxUses?.message}
                {...form.register("maxUses")}
              />
              <DateField
                label="Expiry date (optional)"
                fieldSize="md"
                min={today}
                value={typeof expiresAtVal === "string" ? expiresAtVal : ""}
                onChange={(next) => form.setValue("expiresAt", next || null, { shouldValidate: true, shouldDirty: true })}
                hint={wasExpired ? "Expired. Pick a new date to bring it back." : "Valid through the end of this date"}
                error={errors.expiresAt?.message}
              />
            </div>

            <TextField
              label="Short offer description (optional)"
              fieldSize="md"
              maxLength={140}
              placeholder="e.g. Festive special — 10% off on home & kitchen"
              hint="Shown to the customer with the offer at checkout"
              error={errors.description?.message}
              {...form.register("description")}
            />

            <Controller
              control={form.control}
              name="isPublic"
              render={({ field }) => (
                <SwitchField
                  label="Show to customers at checkout"
                  description={
                    isPublic
                      ? "Listed under Offers, so customers can apply it with one tap."
                      : "Private: it only works for people who type the code (good for WhatsApp or influencer codes)."
                  }
                  checked={Boolean(field.value)}
                  onCheckedChange={field.onChange}
                />
              )}
            />
            {isPublic && (
              <p className={styles.publicNote}>
                <EyeIcon className={styles.noteIcon} aria-hidden /> Customers only see it while it is active, not expired and not used up.
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={close} className={viewStyles.pillBtn}>
              <XIcon className={styles.btnIcon} aria-hidden /> Cancel
            </Button>
            <Button type="submit" disabled={pending} className={viewStyles.createSubmitBtn}>
              {pending ? <Loader2Icon className={cn(styles.btnIcon, styles.spin)} aria-hidden /> : <CheckIcon className={styles.btnIcon} aria-hidden />}
              {promo ? "Save changes" : "Create promo code"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type ExtendDialogProps = {
  promo: PromoCode
  open: boolean
  onOpenChange: (open: boolean) => void
  today: string
}

const NEVER = "never"

/** Move a code's end date (also for an expired code). Quick "+7/+30/+90 days", any date, or no expiry. */
export function PromoExtendDialog({ promo, open, onOpenChange, today }: ExtendDialogProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  useBlockWhile(pending)
  const later = useToastAfter(pending)
  const presets = extendPresets(today, promo.expiresAt)
  // "7d" | "30d" | "90d" | "custom" | "never"
  const [choice, setChoice] = useState<string>("30d")
  const [customDate, setCustomDate] = useState("")
  const [enable, setEnable] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const lifecycle = promoLifecycle(promo, today)
  const nextDate: string | null | undefined =
    choice === NEVER ? null : choice === "custom" ? customDate || undefined : presets.find((p) => p.key === choice)?.date
  const canSubmit = nextDate !== undefined && !pending

  const status = promo.expiresAt
    ? lifecycle === "expired"
      ? `Expired on ${longDate(promo.expiresAt)}`
      : `Valid through ${longDate(promo.expiresAt)} · ${expiryNote(promo.expiresAt, today).toLowerCase()}`
    : "Currently never expires"

  const reset = () => {
    setChoice("30d")
    setCustomDate("")
    setEnable(true)
    setError(null)
  }

  const submit = () => {
    if (nextDate === undefined) return
    setError(null)
    startTransition(async () => {
      const res = await extendPromoCode({ id: promo.id, expiresAt: nextDate, enable: !promo.isActive && enable })
      if (!res.ok) {
        setError(res.fieldErrors?.expiresAt?.[0] ?? res.error)
        toast.error(res.error)
        return
      }
      later(() => {
        onOpenChange(false)
        reset()
        const willWork = (promo.isActive || enable) && !(promo.maxUses !== null && promo.usedCount >= promo.maxUses)
        toast.success(
          nextDate === null
            ? `${promo.code} now never expires.`
            : `${promo.code} extended to ${longDate(nextDate)}.${willWork ? "" : promo.isActive ? " It is still at its usage limit." : " It is still disabled."}`
        )
      })
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent mobileFullScreen className={viewStyles.dialogLgMax}>
        <DialogHeader showCloseButton={!pending}>
          <DialogTitle>Extend {promo.code}</DialogTitle>
          <DialogDescription>{status}</DialogDescription>
        </DialogHeader>
        <DialogBody className={viewStyles.dialogBodySpace4}>
          <fieldset className={styles.optionSet}>
            <legend className={styles.optionLegend}>{lifecycle === "expired" ? "Valid again until" : "Extend until"}</legend>
            <div className={styles.optionGrid}>
              {presets.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={choice === p.key}
                  disabled={pending}
                  onClick={() => setChoice(p.key)}
                  className={cn(styles.optionBtn, choice === p.key && styles.optionBtnOn)}
                >
                  <span className={styles.optionTitle}>{p.label}</span>
                  <span className={styles.optionSub}>{longDate(p.date)}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={choice === "custom"}
                disabled={pending}
                onClick={() => setChoice("custom")}
                className={cn(styles.optionBtn, choice === "custom" && styles.optionBtnOn)}
              >
                <span className={styles.optionTitle}>Pick a date</span>
                <span className={styles.optionSub}>{customDate ? longDate(customDate) : "Any day"}</span>
              </button>
              <button
                type="button"
                aria-pressed={choice === NEVER}
                disabled={pending}
                onClick={() => setChoice(NEVER)}
                className={cn(styles.optionBtn, choice === NEVER && styles.optionBtnOn)}
              >
                <span className={styles.optionTitle}>No expiry</span>
                <span className={styles.optionSub}>Until you disable it</span>
              </button>
            </div>
          </fieldset>

          {choice === "custom" && (
            <DateField
              label="New expiry date"
              fieldSize="md"
              min={today}
              value={customDate}
              onChange={(next) => {
                setCustomDate(next || "")
                setError(null)
              }}
              hint="Valid through the end of this date"
              error={error ?? undefined}
            />
          )}

          <p className={styles.preview} role="status" aria-live="polite">
            {nextDate === undefined
              ? "Choose a date to continue."
              : nextDate === null
                ? "The code will never expire."
                : `New expiry: ${longDate(nextDate)} · ${Math.max(daysUntil(nextDate, today), 0) + 1} days of validity from today`}
          </p>

          {!promo.isActive && (
            <SwitchField
              label="Also enable this code"
              description="It is switched off right now, so customers can't use it even after you extend it."
              checked={enable}
              onCheckedChange={setEnable}
            />
          )}
          {promo.isActive && lifecycle === "limit" && (
            <p className={styles.warnNote}>
              This code has reached its usage limit ({promo.usedCount}/{promo.maxUses}). Extending the date won&apos;t bring it back; raise the limit from Edit.
            </p>
          )}
          {error && choice !== "custom" && (
            <p role="alert" className={styles.errorNote}>
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)} className={viewStyles.pillBtn}>
            <XIcon className={styles.btnIcon} aria-hidden /> Cancel
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={submit} className={viewStyles.createSubmitBtn}>
            {pending ? <Loader2Icon className={cn(styles.btnIcon, styles.spin)} aria-hidden /> : <CalendarPlusIcon className={styles.btnIcon} aria-hidden />}
            Extend validity
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
