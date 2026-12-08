"use client"

import { CheckIcon, ChevronRightIcon, ChevronUpIcon, ClockIcon, Loader2Icon, TicketPercentIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { TextField } from "@/components/form"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { offerHeadline, offerMinimum, offerValidity, rankOffers } from "@/features/settings/promo-offers"
import type { PublicPromoOffer } from "@/features/settings/types"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./promo-offers-dialog.module.css"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  offers: readonly PublicPromoOffer[]
  /** India date from the server (so "Ends today" never reads the clock while rendering). */
  today: string
  /** Items total of the current cart: decides which offers are unlocked and what each one saves. */
  subtotal: number
  appliedCode: string | null
  /** A code is being checked right now (typed or tapped); `applyingCode` says which one when it came from a card. */
  busy: boolean
  applyingCode: string | null
  disabled?: boolean
  codeValue: string
  onCodeChange: (value: string) => void
  codeError: string | null
  onApply: (code: string) => void
  onRemove: () => void
}

/**
 * Checkout → "Save more with coupons": a bottom sheet on phones (centered dialog from 640px) with the type-a-code
 * field on top and every code the shop lists for customers below, each showing what it saves on THIS cart.
 */
export function PromoOffersDialog({
  open,
  onOpenChange,
  offers,
  today,
  subtotal,
  appliedCode,
  busy,
  applyingCode,
  disabled,
  codeValue,
  onCodeChange,
  codeError,
  onApply,
  onRemove,
}: Props) {
  const ranked = rankOffers(offers, subtotal)
  const [listOpen, setListOpen] = useState(true)
  const typedBusy = busy && applyingCode === codeValue.trim().toUpperCase() && !ranked.some((r) => r.offer.code === applyingCode)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent swipeToClose className={styles.offersDialog}>
        <DialogHeader className={styles.offersHeader}>
          <DialogTitle>Save more with coupons</DialogTitle>
          <DialogDescription>{appliedCode ? `${appliedCode} is applied. One code per order: applying another replaces it.` : "One promo code can be used per order."}</DialogDescription>
        </DialogHeader>
        <div className={styles.offersScroll}>
          <form
            className={styles.codeForm}
            onSubmit={(e) => {
              e.preventDefault()
              // React bubbles portal events: without this the checkout <form> around this dialog also submits and jumps a step.
              e.stopPropagation()
              if (codeValue.trim() && !busy && !disabled) onApply(codeValue)
            }}
          >
            <div className={styles.codeRow}>
              <TextField
                label="Coupon code"
                hideLabel
                pill
                fieldSize="lg"
                value={codeValue}
                maxLength={24}
                disabled={busy || disabled}
                onChange={(e) => onCodeChange(e.target.value)}
                placeholder="Enter coupon code"
                autoCapitalize="characters"
                autoComplete="off"
                aria-invalid={codeError ? true : undefined}
                className={styles.codeInput}
              />
              <button type="submit" disabled={!codeValue.trim() || busy || disabled} className={styles.codeApplyBtn}>
                {typedBusy ? <Loader2Icon className={cn(styles.btnIcon, styles.spin)} aria-hidden /> : "Apply"}
              </button>
            </div>
            {codeError && (
              <p role="alert" data-slot="error-shake" className={styles.codeError}>
                {codeError}
              </p>
            )}
          </form>

          <section className={styles.tray}>
            <button type="button" className={styles.trayToggle} aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}>
              <span>Available Coupons ({ranked.length})</span>
              <ChevronUpIcon className={cn(styles.trayChevron, !listOpen && styles.trayChevronClosed)} aria-hidden />
            </button>
            <div className={cn(styles.trayBody, listOpen && styles.trayBodyOpen)} inert={!listOpen}>
              <ul className={styles.offerList} aria-label="Available coupons">
                {ranked.map(({ offer, eligible, saving, shortfall, best }) => {
                  const { title, cap } = offerHeadline(offer)
                  const validity = offerValidity(offer, today)
                  const applied = appliedCode === offer.code
                  const applying = applyingCode === offer.code
                  return (
                    <li key={offer.code} className={cn(styles.offerCard, applied && styles.offerCardApplied)}>
                      <div className={styles.offerTop}>
                        <span className={styles.offerIcon} aria-hidden>
                          <TicketPercentIcon className={styles.offerIconSvg} />
                        </span>
                        <div className={styles.offerHead}>
                          <p className={styles.offerTitle}>
                            {title}
                            {cap && <span className={styles.offerCap}> · {cap}</span>}
                          </p>
                          <p className={styles.offerCode}>
                            Code <span className={styles.offerCodeText}>{offer.code}</span>
                          </p>
                        </div>
                        {best && !applied && <span className={styles.bestTag}>Best saving</span>}
                      </div>
                      <div className={styles.ticketDivider} aria-hidden />
                      <ul className={styles.termList}>
                        <li className={styles.termItem}>{offerMinimum(offer)}</li>
                        {offer.description && <li className={styles.termItem}>{offer.description}</li>}
                        {validity && (
                          <li className={cn(styles.termItem, styles.termValidity)}>
                            <ClockIcon className={styles.termIcon} aria-hidden /> {validity}
                          </li>
                        )}
                      </ul>
                      {applied ? (
                        <div className={cn(styles.offerStrip, styles.stripApplied)}>
                          <p className={styles.stripText}>
                            <CheckIcon className={styles.termIcon} aria-hidden /> Applied · saving <strong>{formatPrice(saving)}</strong>
                          </p>
                          <button type="button" disabled={disabled} onClick={onRemove} className={styles.stripAction} aria-label={`Remove promo code ${offer.code}`}>
                            <XIcon className={styles.termIcon} aria-hidden /> Remove
                          </button>
                        </div>
                      ) : eligible ? (
                        <div className={cn(styles.offerStrip, styles.stripEligible)}>
                          <p className={styles.stripText}>
                            You save <strong>{formatPrice(saving)}</strong> on this order
                          </p>
                          <button
                            type="button"
                            disabled={disabled || busy}
                            onClick={() => onApply(offer.code)}
                            className={styles.stripAction}
                            aria-label={`Apply promo code ${offer.code}`}
                          >
                            {applying ? <Loader2Icon className={cn(styles.termIcon, styles.spin)} aria-hidden /> : "Apply"}
                          </button>
                        </div>
                      ) : (
                        <div className={cn(styles.offerStrip, styles.stripLocked)}>
                          <p className={styles.stripText}>
                            Shop for <strong>{formatPrice(shortfall)}</strong> more to unlock
                          </p>
                          <Link href="/products" onClick={() => onOpenChange(false)} className={styles.stripAction}>
                            Add items <ChevronRightIcon className={styles.termIcon} aria-hidden />
                          </Link>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
