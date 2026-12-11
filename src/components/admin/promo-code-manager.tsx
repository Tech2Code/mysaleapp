"use client"

import { CalendarPlusIcon, CopyIcon, EyeIcon, Loader2Icon, PencilIcon, PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect, useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { useBlockWhile } from "@/components/shared/busy-overlay"
import { Button } from "@/components/ui/button"
import { deletePromoCode, togglePromoCode } from "@/features/settings/actions"
import { expiryNote, promoLifecycle } from "@/features/settings/promo-expiry"
import type { PromoCode } from "@/features/settings/types"
import { useToastAfter } from "@/hooks/use-toast-after"
import { formatDate, formatPrice } from "@/lib/format"
import { todayIST } from "@/lib/validation"
import { cn } from "@/lib/utils"
import viewStyles from "./admin-views.module.css"
import { PromoExtendDialog, PromoFormDialog } from "./promo-code-dialogs"
import styles from "./promo-code-dialogs.module.css"

const STATUS = {
  disabled: { label: "Disabled", tone: viewStyles.statusDisabled },
  expired: { label: "Expired", tone: viewStyles.statusExpired },
  limit: { label: "Limit reached", tone: viewStyles.statusLimit },
  active: { label: "Active", tone: viewStyles.statusActive },
} as const

const HIDDEN_WHY = {
  disabled: "disabled",
  expired: "expired",
  limit: "at its usage limit",
} as const

/** Admin → Settings → Promo codes: create, edit, extend, enable/disable and delete discount codes. */
export function PromoCodeManager({ promoCodes }: { promoCodes: PromoCode[] }) {
  const router = useRouter()
  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<PromoCode | null>(null)
  const [extendTarget, setExtendTarget] = useState<PromoCode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PromoCode | null>(null)
  const [pending, startTransition] = useTransition()
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [today, setToday] = useState<string | undefined>(undefined)
  const [visibleCount, setVisibleCount] = useState(12)
  useBlockWhile(pending)
  const later = useToastAfter(pending)

  useEffect(() => {
    const nowDay = todayIST()
    queueMicrotask(() => setToday(nowDay))
  }, [])

  // Cache Components keeps this page mounted when you leave it: never come back to an open dialog.
  useLayoutEffect(() => {
    return () => {
      setCreateOpen(false)
      setEditTarget(null)
      setExtendTarget(null)
      setDeleteTarget(null)
    }
  }, [])

  const handleToggle = (promo: PromoCode, nextActive: boolean) => {
    setTogglingId(promo.id)
    startTransition(async () => {
      const res = await togglePromoCode({ id: promo.id, isActive: nextActive })
      setTogglingId(null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      later(() => toast.success(`${promo.code} ${nextActive ? "enabled" : "disabled"}.`))
      router.refresh()
    })
  }

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    const target = deleteTarget
    startTransition(async () => {
      const res = await deletePromoCode({ id: target.id })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      later(() => {
        setDeleteTarget(null)
        toast.success(`Promo code ${target.code} deleted.`)
      })
      router.refresh()
    })
  }

  return (
    <section className={viewStyles.promoSection}>
      <div className={viewStyles.promoHeader}>
        <div>
          <h2 className={viewStyles.promoTitle}>
            <TicketPercentIcon className={viewStyles.promoTitleIcon} aria-hidden />
            Promo codes &amp; discount coupons
          </h2>
          <p className={viewStyles.promoSub}>
            Create discount codes for sales or festive offers. Turn on &quot;Show to customers&quot; to list a code under Offers at checkout; other codes only work when typed in.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => setCreateOpen(true)} className={viewStyles.newPromoBtn}>
          <PlusIcon className={viewStyles.iconMd} /> New promo code
        </Button>
      </div>

      {promoCodes.length === 0 ? (
        <div className={viewStyles.promoEmpty}>
          <p className={viewStyles.promoEmptyTitle}>No promo codes yet</p>
          <p className={viewStyles.promoEmptySub}>
            Create a code like <span className={viewStyles.codeExample}>WELCOME10</span> or <span className={viewStyles.codeExample}>DIWALI100</span> so customers can apply it at checkout.
          </p>
        </div>
      ) : (
        <>
          <div className={viewStyles.promoGrid}>
            {promoCodes.slice(0, visibleCount).map((promo) => {
            const lifecycle = today ? promoLifecycle(promo, today) : promo.isActive ? "active" : "disabled"
            const isExpired = lifecycle === "expired"
            const live = lifecycle === "active"
            const status = STATUS[lifecycle]

            const discountSummary =
              promo.discountType === "percent"
                ? `${promo.discountValue}% OFF${promo.maxDiscountAmount ? ` (up to ${formatPrice(promo.maxDiscountAmount)})` : ""}`
                : `${formatPrice(promo.discountValue)} OFF`

            return (
              <div key={promo.id} className={cn(viewStyles.promoCard, live ? viewStyles.promoCardActive : viewStyles.promoCardInactive)}>
                <div className={viewStyles.promoCardTop}>
                  <div className={viewStyles.promoCardInfo}>
                    <div className={viewStyles.promoTagRow}>
                      <span className={viewStyles.promoCodeTag}>{promo.code}</span>
                      <button
                        type="button"
                        aria-label={`Copy promo code ${promo.code}`}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(promo.code)
                            toast.success(`Copied ${promo.code}`)
                          } catch {
                            toast.error("Could not copy code")
                          }
                        }}
                        className={viewStyles.copyBtn}
                      >
                        <CopyIcon className={viewStyles.iconSm} />
                      </button>
                      <span className={cn(viewStyles.statusPill, status.tone)}>{status.label}</span>
                    </div>
                    <p className={viewStyles.promoDiscountText}>
                      {discountSummary}
                      {promo.minOrderAmount > 0 ? ` · Min order ${formatPrice(promo.minOrderAmount)}` : " · No min order"}
                    </p>
                    {promo.description && <p className={viewStyles.promoDescText}>{promo.description}</p>}
                    {promo.isPublic && (
                      <p className={styles.visibilityNote}>
                        <EyeIcon className={styles.noteIcon} aria-hidden />
                        {live ? "Shown to customers" : `Public, but hidden while ${HIDDEN_WHY[lifecycle]}`}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label={`Delete promo code ${promo.code}`}
                    disabled={pending}
                    onClick={() => setDeleteTarget(promo)}
                    className={viewStyles.deletePromoBtn}
                  >
                    <Trash2Icon className={viewStyles.iconMd} />
                  </button>
                </div>

                {isExpired && promo.expiresAt && today && (
                  <p role="status" className={styles.expiredBanner}>
                    {expiryNote(promo.expiresAt, today)} · customers can&apos;t use it. Extend it to bring it back.
                  </p>
                )}

                <div className={viewStyles.promoCardBottom}>
                  <div className={viewStyles.promoUsageMeta}>
                    <span className={viewStyles.promoUsedCount}>
                      Used: {promo.usedCount}
                      {promo.maxUses !== null ? ` / ${promo.maxUses}` : " (unlimited)"}
                    </span>
                    {promo.expiresAt && (
                      <span>
                        {isExpired ? "Expired" : "Expires"} {formatDate(`${promo.expiresAt}T00:00:00+05:30`)}
                        {!isExpired && today ? ` · ${expiryNote(promo.expiresAt, today).toLowerCase()}` : ""}
                      </span>
                    )}
                  </div>
                  <div className={cn(viewStyles.promoActions, styles.cardActions)}>
                    <Button type="button" variant="outline" size="xs" disabled={pending} onClick={() => setEditTarget(promo)} className={viewStyles.togglePromoBtn}>
                      <PencilIcon className={styles.actionIcon} aria-hidden /> Edit
                    </Button>
                    {promo.expiresAt && today && (
                      <Button
                        type="button"
                        variant={isExpired ? "default" : "outline"}
                        size="xs"
                        disabled={pending}
                        onClick={() => setExtendTarget(promo)}
                        className={viewStyles.togglePromoBtn}
                      >
                        <CalendarPlusIcon className={styles.actionIcon} aria-hidden /> Extend
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant={promo.isActive ? "destructiveOutline" : "default"}
                      size="xs"
                      disabled={pending}
                      onClick={() => handleToggle(promo, !promo.isActive)}
                      className={viewStyles.togglePromoBtn}
                    >
                      {togglingId === promo.id && <Loader2Icon className={cn(viewStyles.iconXs, viewStyles.spinIcon)} />}
                      {promo.isActive ? "Disable" : "Enable"}
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
          </div>
          {promoCodes.length > visibleCount && (
            <div className={viewStyles.listLoadMoreRow}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((n) => n + 12)}
                className={viewStyles.listLoadMoreBtn}
              >
                Show more promo codes ({promoCodes.length - visibleCount} remaining)
              </Button>
            </div>
          )}
        </>
      )}

      <PromoFormDialog key="create" open={createOpen} onOpenChange={setCreateOpen} today={today} />
      {editTarget && (
        <PromoFormDialog key={editTarget.id} promo={editTarget} open onOpenChange={(next) => !next && setEditTarget(null)} today={today} />
      )}
      {extendTarget && today && (
        <PromoExtendDialog key={extendTarget.id} promo={extendTarget} today={today} open onOpenChange={(next) => !next && setExtendTarget(null)} />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => !next && !pending && setDeleteTarget(null)}
        title={`Delete promo code ${deleteTarget?.code ?? ""}?`}
        description={
          <>
            Customers will no longer be able to use <strong className={viewStyles.monoStrong}>{deleteTarget?.code}</strong>. Past orders that used this code keep their discount history.
          </>
        }
        confirmLabel="Delete promo code"
        cancelLabel="Cancel"
        destructive
        pending={pending}
        onConfirm={handleConfirmDelete}
      />
    </section>
  )
}
