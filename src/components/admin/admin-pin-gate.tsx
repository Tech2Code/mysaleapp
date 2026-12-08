"use client"

import { KeyRoundIcon, Loader2Icon, LockIcon, LogOutIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import { TextField } from "@/components/form"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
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
import { disableAdminPin, setAdminPin, unlockAdminWithPassword, verifyAdminPin } from "@/features/auth/account-actions"
import { ADMIN_LOCKED_MESSAGE, safeAdminReturnPath, type AdminPinMode, type AdminPinStatus } from "@/features/auth/account-schema"
import { useAdminSignOut } from "@/hooks/use-admin-sign-out"
import { LIMITS } from "@/lib/validation"
import {
  PIN_READY_EVENT,
  notifyAdminPinChanged,
  peekReturnTarget,
  rememberReturnTarget,
  takeReturnTarget,
  unlockDestination,
  useAdminPinState,
  usePinWindowTimer,
  type PinGateMode,
} from "./admin-pin-sync"
import styles from "./admin-core.module.css"

type UnlockResult = { unlockedAt: number; mode?: AdminPinMode; hasPin?: boolean }

/**
 * The PIN lock screen. It lives at the top of the admin layout (not inside the top bar) so its blur covers the whole
 * viewport, opens with no loader, and the unlock returns to the screen that was locked.
 */
export function AdminPinGate({
  email,
  lastSignInAt,
  pinStatus,
}: {
  email: string
  lastSignInAt: string | null
  pinStatus: AdminPinStatus
}) {
  const router = useRouter()
  const { pinState, gateMode, setGateMode, setPinState } = useAdminPinState(pinStatus, lastSignInAt)
  usePinWindowTimer(pinState, lastSignInAt, setGateMode)
  const { signOut, pending: signingOut } = useAdminSignOut()

  // Safety net: when the server says "screen is locked" (cookie expired / locked elsewhere) its error shows up as a
  // toast; open the PIN prompt right away instead of leaving the admin with only an error.
  useEffect(() => {
    let frame = 0
    const scan = () => {
      frame = 0
      for (const node of document.querySelectorAll("[data-sonner-toast]:not([data-pin-handled])")) {
        if (!node.textContent?.includes(ADMIN_LOCKED_MESSAGE)) continue
        node.setAttribute("data-pin-handled", "1")
        notifyAdminPinChanged({ mode: "enabled", hasPin: true, unlockedAt: 0, manualLock: true })
        break
      }
    }
    const observer = new MutationObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(scan)
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  // Tell the early shield whether the screen is really locked.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(PIN_READY_EVENT, { detail: { locked: gateMode !== "none" } }))
  }, [gateMode])

  // The unlock brings back the screen that was locked. A page that was loaded while locked (a reload or a new tab) is the
  // empty lock page, so it goes there with a full navigation (the router only knows /admin). A page that was locked while
  // open is left alone, unless the server redirected it to the lock address meanwhile (/admin?return=...): then the
  // unlock follows that return target instead of staying on the dashboard.
  const openedLocked = useRef(gateMode === "unlock")
  const previousMode = useRef<PinGateMode>(gateMode)
  useEffect(() => {
    const wasOpen = previousMode.current !== "none"
    previousMode.current = gateMode
    if (!wasOpen || gateMode !== "none") return
    const back = unlockDestination(window.location.search, openedLocked.current ? takeReturnTarget() : null)
    // A ?return= address means the server redirected here: a soft router.replace can hit the router's cached redirect
    // (back to /admin?return=...) and leave the dashboard under the old URL, so use a full navigation.
    const redirected = safeAdminReturnPath(new URLSearchParams(window.location.search).get("return")) !== null
    if (back && (openedLocked.current || redirected)) window.location.replace(back)
    else if (back) router.replace(back)
    else if (openedLocked.current) router.refresh()
  }, [gateMode, router])

  // The address bar keeps showing the locked screen even though the page is the empty /admin lock page.
  useEffect(() => {
    if (!openedLocked.current) return
    const fromUrl = safeAdminReturnPath(new URLSearchParams(window.location.search).get("return"))
    if (fromUrl) rememberReturnTarget(fromUrl)
    const back = peekReturnTarget()
    if (back) window.history.replaceState(window.history.state, "", back)
  }, [])

  // Windows-style: the page underneath is frozen, not removed. Nothing in it can be clicked, typed into or tabbed to
  // while locked (including content mounted later and dialogs portaled to <body>), and the focus goes back to where it
  // was after the unlock. Toasts and the lock dialog itself stay live.
  const backdropRef = useRef<HTMLDivElement>(null)
  const locked = gateMode !== "none"
  useEffect(() => {
    const shell = backdropRef.current?.parentElement
    if (!locked || !shell) return
    const frozen = new Set<Element>()
    const keepLive = (el: Element) =>
      el === backdropRef.current ||
      el === shell ||
      el.matches("script, style, link, template") ||
      el.querySelector("[data-pin-gate], [data-sonner-toaster]") !== null ||
      el.matches("[data-sonner-toaster]")
    const freeze = () => {
      for (const el of [...shell.children, ...document.body.children]) {
        if (frozen.has(el)) {
          // the lock dialog's portal can appear after it was frozen: free it again
          if (el.querySelector("[data-pin-gate]")) {
            el.removeAttribute("inert")
            frozen.delete(el)
          }
          continue
        }
        if (keepLive(el)) continue
        el.setAttribute("inert", "")
        frozen.add(el)
      }
    }
    freeze()
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    let frame = 0
    const observer = new MutationObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(() => ((frame = 0), freeze()))
    })
    observer.observe(shell, { childList: true })
    observer.observe(document.body, { childList: true })
    return () => {
      observer.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
      for (const el of frozen) el.removeAttribute("inert")
      if (focused?.isConnected) focused.focus({ preventScroll: true })
    }
  }, [locked])

  const onUnlocked = (next: UnlockResult) => {
    setPinState((prev) => ({ ...prev, ...next, manualLock: false }))
    setGateMode("none")
    notifyAdminPinChanged({ ...next, manualLock: false })
  }

  if (gateMode === "none") return null

  return (
    <>
      <div ref={backdropRef} data-admin-pin-locked="" aria-hidden className={styles.pinLockBackdrop} />
      <AdminPinGateDialog
        key={gateMode}
        gateMode={gateMode}
        email={email}
        onUnlocked={onUnlocked}
        onSignOut={signOut}
        signingOut={signingOut}
      />
    </>
  )
}

/** Blurs the page the moment a manual lock is known from the request cookie, before the gate itself has loaded. */
export function AdminLockShield() {
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    const hide = () => setHidden(true)
    window.addEventListener(PIN_READY_EVENT, hide)
    // Safety net: never leave the page blurred if the gate could not load.
    const timer = window.setTimeout(hide, 8000)
    return () => {
      window.removeEventListener(PIN_READY_EVENT, hide)
      window.clearTimeout(timer)
    }
  }, [])

  if (hidden) return null
  return <div data-admin-pin-locked="" aria-hidden className={styles.pinLockBackdrop} />
}

function AdminPinGateDialog({
  gateMode,
  email,
  onUnlocked,
  onSignOut,
  signingOut,
}: {
  gateMode: PinGateMode
  email: string
  onUnlocked: (next: UnlockResult) => void
  onSignOut: () => void
  signingOut: boolean
}) {
  const [pending, startTransition] = useTransition()
  const busy = pending || signingOut

  const [pin, setPin] = useState("")
  const [confirmPin, setConfirmPin] = useState("")
  const [pinError, setPinError] = useState<string | null>(null)
  const [confirmPinError, setConfirmPinError] = useState<string | null>(null)
  const pinInputRef = useRef<HTMLInputElement>(null)

  const [forgotMode, setForgotMode] = useState(false)
  const [password, setPassword] = useState("")
  const [recoveryAction, setRecoveryAction] = useState<"unlock" | "reset" | "disable">("reset")
  const [newPin, setNewPin] = useState("")
  const [newPinConfirm, setNewPinConfirm] = useState("")
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [newPinError, setNewPinError] = useState<string | null>(null)
  const [newPinConfirmError, setNewPinConfirmError] = useState<string | null>(null)

  // Keep the cursor in the PIN box after a wrong PIN, once the check has finished (the box must not be remounted for the shake).
  useEffect(() => {
    if (pinError && !pending) pinInputRef.current?.focus()
  }, [pinError, pending])

  const leaveRecovery = () => {
    setForgotMode(false)
    setPassword("")
    setNewPin("")
    setNewPinConfirm("")
    setPasswordError(null)
    setNewPinError(null)
    setNewPinConfirmError(null)
  }

  const submitPinUnlock = (pinValue: string) => {
    if (!/^\d{4}$/.test(pinValue)) {
      setPinError("Enter your 4-digit PIN")
      return
    }
    setPinError(null)
    startTransition(async () => {
      const res = await verifyAdminPin({ pin: pinValue })
      if (!res.ok) {
        // The wrong PIN is shown on the field itself (and shakes via FieldShell), not in a toast.
        setPin("")
        setPinError(res.error)
        return
      }
      onUnlocked({ unlockedAt: res.data.unlockedAt, mode: "enabled", hasPin: true })
    })
  }

  const submitFirstTimeSetup = (e: React.FormEvent) => {
    e.preventDefault()
    setPinError(null)
    setConfirmPinError(null)
    if (!/^\d{4}$/.test(pin)) {
      setPinError("Enter a 4-digit numeric PIN")
      return
    }
    if (pin !== confirmPin) {
      setConfirmPinError("PINs don't match")
      return
    }
    startTransition(async () => {
      const res = await setAdminPin({ pin, confirm: confirmPin })
      if (!res.ok) {
        setPinError(res.fieldErrors?.pin?.[0] ?? null)
        setConfirmPinError(res.fieldErrors?.confirm?.[0] ?? null)
        toast.error(res.error)
        return
      }
      onUnlocked({ unlockedAt: res.data.unlockedAt, mode: "enabled", hasPin: true })
    })
  }

  const handleSkipPinSetup = () => {
    startTransition(async () => {
      const res = await disableAdminPin()
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      onUnlocked({ unlockedAt: res.data.unlockedAt, mode: "disabled", hasPin: false })
      toast.info("PIN lock turned off. You can enable it anytime in My account.")
    })
  }

  const submitPasswordRecovery = (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError(null)
    setNewPinError(null)
    setNewPinConfirmError(null)
    if (!password) {
      setPasswordError("Enter your account password")
      return
    }
    if (recoveryAction === "reset") {
      if (!/^\d{4}$/.test(newPin)) {
        setNewPinError("Enter a new 4-digit PIN")
        return
      }
      if (newPin !== newPinConfirm) {
        setNewPinConfirmError("New PINs don't match")
        return
      }
    }
    startTransition(async () => {
      const res = await unlockAdminWithPassword({
        password,
        action: recoveryAction,
        newPin: recoveryAction === "reset" ? newPin : undefined,
        confirmPin: recoveryAction === "reset" ? newPinConfirm : undefined,
      })
      if (!res.ok) {
        setPasswordError(res.fieldErrors?.password?.[0] ?? null)
        setNewPinError(res.fieldErrors?.newPin?.[0] ?? null)
        setNewPinConfirmError(res.fieldErrors?.confirmPin?.[0] ?? null)
        toast.error(res.error)
        return
      }
      onUnlocked({
        unlockedAt: res.data.unlockedAt,
        mode: res.data.mode,
        hasPin: res.data.mode === "enabled",
      })
    })
  }

  return (
    <Dialog
      open
      onOpenChange={() => {}}
      onBackStep={() => {
        if (forgotMode) leaveRecovery()
        return true
      }}
    >
      <DialogContent showCloseButton={false} data-pin-gate="" className={styles.pinDialogContent}>
        {gateMode === "setup-prompt" ? (
          <form onSubmit={submitFirstTimeSetup} noValidate className={styles.pinDialogForm}>
            <DialogHeader showCloseButton={false}>
              <div className={styles.pinHeaderRow}>
                <KeyRoundIcon className={styles.icon20} aria-hidden />
                <DialogTitle>Set a 4-digit Quick PIN?</DialogTitle>
              </div>
              <DialogDescription>
                You&apos;ve been signed in for 12 hours. Set a 4-digit PIN for quick 12-hour unlocks during your 7-day session, or choose &ldquo;Don&apos;t use PIN&rdquo; to stay unlocked.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <fieldset disabled={busy} className={styles.pinFieldset}>
              <div className={styles.twoColGrid3}>
                <TextField
                  label="4-digit PIN"
                  kind="adminPin"
                  fieldSize="md"
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value)
                    setPinError(null)
                  }}
                  error={pinError ?? undefined}
                />
                <TextField
                  label="Confirm PIN"
                  kind="adminPin"
                  fieldSize="md"
                  placeholder="••••"
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value)
                    setConfirmPinError(null)
                  }}
                  error={
                    confirmPinError ??
                    (pin.length === 4 && confirmPin.length === 4 && pin !== confirmPin
                      ? "PINs don't match"
                      : undefined)
                  }
                />
              </div>
              </fieldset>
            </DialogBody>
            <DialogFooter className={styles.pinDialogFooter}>
              <Button type="button" variant="ghost" disabled={busy} onClick={handleSkipPinSetup} className={styles.roundedFullBtn}>
                Don&apos;t use PIN
              </Button>
              <Button
                type="submit"
                disabled={busy || pin.length !== 4 || confirmPin.length !== 4}
                className={styles.roundedFullBtn}
              >
                {pending && <Loader2Icon className={styles.spinIcon} />} Save 4-digit PIN
              </Button>
            </DialogFooter>
          </form>
        ) : !forgotMode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submitPinUnlock(pin)
            }}
            noValidate
            className={styles.pinDialogForm}
          >
            <DialogHeader showCloseButton={false}>
              <div className={styles.pinHeaderRow}>
                <LockIcon className={styles.icon20} aria-hidden />
                <DialogTitle>Admin screen locked</DialogTitle>
              </div>
              <DialogDescription>
                Signed in as <span className={styles.emailHighlight}>{email}</span>. Enter your 4-digit PIN to continue for the next 12 hours.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <fieldset disabled={busy} className={styles.pinFieldset}>
              <div>
                <TextField
                  ref={pinInputRef}
                  label="4-digit PIN"
                  kind="adminPin"
                  fieldSize="md"
                  placeholder="••••"
                  autoFocus
                  value={pin}
                  error={pinError ?? undefined}
                  onChange={(e) => {
                    const val = e.target.value
                    setPin(val)
                    setPinError(null)
                    if (val.length === 4 && !busy) submitPinUnlock(val)
                  }}
                />
              </div>
              <div className={styles.forgotPinRow}>
                {pending ? (
                  <p role="status" className={styles.pinStatus}>
                    <Loader2Icon className={styles.spinIcon} aria-hidden /> Verifying PIN…
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(true)
                      setPasswordError(null)
                      setNewPinError(null)
                      setNewPinConfirmError(null)
                    }}
                    className={styles.textPrimaryLinkBtn}
                  >
                    Forgot PIN? Unlock or reset with password
                  </button>
                )}
              </div>
              </fieldset>
            </DialogBody>
            <DialogFooter className={styles.pinDialogFooter}>
              <Button type="button" variant="destructiveOutline" disabled={busy} onClick={onSignOut} className={styles.roundedFullBtn}>
                <LogOutIcon /> Sign out
              </Button>
              <Button type="submit" disabled={busy || pin.length !== 4} className={styles.roundedFullBtn}>
                {pending && <Loader2Icon className={styles.spinIcon} />} Unlock
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={submitPasswordRecovery} noValidate className={styles.pinDialogForm}>
            <DialogHeader showCloseButton={false}>
              <div className={styles.pinHeaderRow}>
                <KeyRoundIcon className={styles.icon20} aria-hidden />
                <DialogTitle>Unlock or reset PIN with password</DialogTitle>
              </div>
              <DialogDescription>
                Verify your account password for <span className={styles.emailHighlight}>{email}</span> to set a new PIN, unlock, or turn PIN lock off.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <fieldset disabled={busy} className={styles.pinFieldset}>
              <TextField
                label="Account password"
                type="password"
                fieldSize="md"
                autoComplete="current-password"
                maxLength={LIMITS.password.max}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setPasswordError(null)
                }}
                error={passwordError ?? undefined}
              />
              <div className={styles.recoveryOptionsWrap}>
                <span className={styles.recoveryLabel}>After verifying password:</span>
                <SegmentedTabs
                  layout="equal"
                  size="sm"
                  ariaLabel="Recovery action"
                  value={recoveryAction}
                  onChange={(next) => {
                    setRecoveryAction(next)
                    setPasswordError(null)
                    setNewPinError(null)
                    setNewPinConfirmError(null)
                  }}
                  items={[
                    { value: "reset", label: "Set new PIN" },
                    { value: "unlock", label: "Unlock only" },
                    { value: "disable", label: "Don't use PIN" },
                  ]}
                />
              </div>
              {recoveryAction === "reset" && (
                <div className={styles.twoColGrid3}>
                  <TextField
                    label="New 4-digit PIN"
                    kind="adminPin"
                    fieldSize="md"
                    placeholder="••••"
                    value={newPin}
                    onChange={(e) => {
                      setNewPin(e.target.value)
                      setNewPinError(null)
                    }}
                    error={newPinError ?? undefined}
                  />
                  <TextField
                    label="Confirm new PIN"
                    kind="adminPin"
                    fieldSize="md"
                    placeholder="••••"
                    value={newPinConfirm}
                    onChange={(e) => {
                      setNewPinConfirm(e.target.value)
                      setNewPinConfirmError(null)
                    }}
                    error={
                      newPinConfirmError ??
                      (newPin.length === 4 && newPinConfirm.length === 4 && newPin !== newPinConfirm
                        ? "New PINs don't match"
                        : undefined)
                    }
                  />
                </div>
              )}
              </fieldset>
            </DialogBody>
            <DialogFooter className={styles.pinDialogFooter}>
              <Button type="button" variant="ghost" disabled={busy} onClick={leaveRecovery} className={styles.roundedFullBtn}>
                Back to PIN
              </Button>
              <Button type="submit" disabled={busy || !password} className={styles.roundedFullBtn}>
                {pending && <Loader2Icon className={styles.spinIcon} />}
                {recoveryAction === "reset"
                  ? "Save new PIN & unlock"
                  : recoveryAction === "disable"
                    ? "Turn off PIN & unlock"
                    : "Unlock now"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
