"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { ADMIN_PIN_WINDOW_MS, safeAdminReturnPath, type AdminPinStatus } from "@/features/auth/account-schema"

/** Window events that keep the lock gate, the account menu and the PIN form in step (and other tabs via localStorage). */
const PIN_SYNC_EVENT = "kk-admin-pin-changed"
const PIN_STORAGE_KEY = "kk_admin_pin_sync"
/** Fired by the lock gate once it knows whether the screen is really locked, so the early shield can step aside. */
export const PIN_READY_EVENT = "kk-admin-pin-ready"
/** Where the unlock returns to after a reload while locked (this tab's session storage). */
const RETURN_KEY = "kk_admin_return"

export type PinGateMode = "none" | "unlock" | "setup-prompt"

export function notifyAdminPinChanged(next: Partial<AdminPinStatus>, options?: { broadcast?: boolean }) {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(PIN_SYNC_EVENT, { detail: next }))
  if (options?.broadcast === false) return
  try {
    window.localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify({ ...next, ts: Date.now() }))
  } catch {
    // Ignore storage quota / private mode errors
  }
}

/** The screen to come back to after the unlock. Stored per tab, so the lock page's address stays a plain /admin. */
export function rememberReturnTarget(path: string) {
  try {
    window.sessionStorage.setItem(RETURN_KEY, path)
  } catch {
    // Storage blocked: the unlock simply opens the dashboard.
  }
}

/** The remembered screen, if any (only safe /admin/... paths are ever returned). */
export function peekReturnTarget(): string | null {
  try {
    return safeAdminReturnPath(window.sessionStorage.getItem(RETURN_KEY))
  } catch {
    return null
  }
}

/** Reads and forgets the remembered screen. */
export function takeReturnTarget(): string | null {
  const back = peekReturnTarget()
  try {
    window.sessionStorage.removeItem(RETURN_KEY)
  } catch {
    // ignore
  }
  return back
}

/**
 * Locks the screen like Windows does: the lock screen covers the page at once and everything underneath (open dialogs,
 * unsaved edits, scroll) is left exactly as it was, ready for the unlock. The cookie is stamped on the server in the
 * background (which stops any new data or action), other tabs are told once it is, and a server refusal rolls the lock back.
 */
export function lockAdminNow(previousUnlockedAt: number) {
  const locked = { manualLock: true, unlockedAt: 0 }
  const rollback = (message: string) => {
    notifyAdminPinChanged({ manualLock: false, unlockedAt: previousUnlockedAt || Date.now() }, { broadcast: false })
    toast.error(message)
  }
  notifyAdminPinChanged(locked, { broadcast: false })
  void fetch("/admin/lock-screen", { method: "POST", credentials: "same-origin", cache: "no-store" })
    .then(async (response) => {
      const res = (await response.json()) as { ok: boolean; error?: string }
      if (!res.ok) return rollback(res.error ?? "Couldn't lock the screen. Please try again.")
      notifyAdminPinChanged(locked)
    })
    .catch(() => rollback("Couldn't lock the screen. Please try again."))
}

export function computeGateMode(
  pin: AdminPinStatus | undefined,
  lastSignInAt?: string | null,
  nowMs?: number
): PinGateMode {
  if (!pin || pin.mode === "disabled") return "none"
  if (pin.mode === "enabled" && pin.hasPin) {
    if (
      pin.manualLock ||
      !pin.unlockedAt ||
      (nowMs !== undefined && nowMs - pin.unlockedAt >= ADMIN_PIN_WINDOW_MS)
    ) {
      return "unlock"
    }
    return "none"
  }
  if (pin.mode === "unset" && nowMs !== undefined) {
    const baseTime =
      pin.unlockedAt > 0 ? pin.unlockedAt : lastSignInAt ? Date.parse(lastSignInAt) || 0 : 0
    if (baseTime > 0 && nowMs - baseTime >= ADMIN_PIN_WINDOW_MS) return "setup-prompt"
  }
  return "none"
}

function toPinState(status: AdminPinStatus | undefined, lastSignInAt?: string | null): AdminPinStatus {
  return {
    mode: status?.mode ?? "unset",
    hasPin: status?.hasPin ?? false,
    updatedAt: status?.updatedAt ?? null,
    lockedUntil: status?.lockedUntil ?? null,
    unlockedAt:
      status?.mode === "enabled" && status?.hasPin
        ? (status.unlockedAt ?? 0)
        : status?.unlockedAt || (lastSignInAt ? Date.parse(lastSignInAt) || 0 : 0),
    manualLock: status?.manualLock ?? false,
  }
}

/**
 * PIN state shared by the lock gate and the account menu: starts from the server snapshot, follows live events
 * (this tab, other tabs, the account form) and ignores a stale server snapshot that arrives after a local lock.
 */
export function useAdminPinState(status: AdminPinStatus | undefined, lastSignInAt?: string | null) {
  const [pinState, setPinState] = useState<AdminPinStatus>(() => toPinState(status, lastSignInAt))
  const [gateMode, setGateMode] = useState<PinGateMode>(() => computeGateMode(status, lastSignInAt))
  const [lockedAt, setLockedAt] = useState(0)
  const [prevStatus, setPrevStatus] = useState(status)

  if (status && status !== prevStatus) {
    setPrevStatus(status)
    // A snapshot that was rendered before our local lock must never undo it.
    const staleAfterLock = lockedAt > 0 && !status.manualLock && (status.unlockedAt ?? 0) <= lockedAt
    if (!staleAfterLock) {
      setPinState(toPinState(status, lastSignInAt))
      setGateMode(computeGateMode(status, lastSignInAt))
    }
  }

  useEffect(() => {
    const applyPatch = (detail: Partial<AdminPinStatus> | null | undefined) => {
      if (!detail) return
      setPinState((prev) => ({ ...prev, ...detail }))
      if (detail.mode === "disabled") {
        setGateMode("none")
      } else if (detail.manualLock) {
        setLockedAt(Date.now())
        setGateMode("unlock")
      } else if (
        detail.manualLock === false &&
        detail.unlockedAt &&
        Date.now() - detail.unlockedAt < ADMIN_PIN_WINDOW_MS
      ) {
        setGateMode("none")
      }
    }
    const onPinSync = (e: Event) => applyPatch((e as CustomEvent<Partial<AdminPinStatus>>).detail)
    const onStorage = (e: StorageEvent) => {
      if (e.key !== PIN_STORAGE_KEY || !e.newValue) return
      try {
        applyPatch(JSON.parse(e.newValue) as Partial<AdminPinStatus>)
      } catch {
        // Ignore malformed storage payload
      }
    }
    window.addEventListener(PIN_SYNC_EVENT, onPinSync)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener(PIN_SYNC_EVENT, onPinSync)
      window.removeEventListener("storage", onStorage)
    }
  }, [])

  return { pinState, gateMode, setGateMode, setPinState }
}

/** Opens the gate when the 12-hour unlock window ends (or the first-time setup prompt is due). Gate-only. */
export function usePinWindowTimer(
  pinState: AdminPinStatus,
  lastSignInAt: string | null | undefined,
  setGateMode: (mode: PinGateMode) => void
) {
  const { hasPin, manualLock, mode, unlockedAt } = pinState
  useEffect(() => {
    if (mode === "disabled") return
    let timerId: number | null = null

    const open = () => {
      if (mode === "enabled" && hasPin) setGateMode("unlock")
      else if (mode === "unset") setGateMode("setup-prompt")
    }
    const check = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId)
        timerId = null
      }
      if (mode === "enabled" && hasPin) {
        if (manualLock || !unlockedAt) return setGateMode("unlock")
        const remaining = unlockedAt + ADMIN_PIN_WINDOW_MS - Date.now()
        if (remaining <= 0) return setGateMode("unlock")
        timerId = window.setTimeout(open, Math.min(remaining, 2_147_483_647))
        return
      }
      if (mode === "unset") {
        const base = unlockedAt > 0 ? unlockedAt : lastSignInAt ? Date.parse(lastSignInAt) || 0 : 0
        if (!base) return
        const remaining = base + ADMIN_PIN_WINDOW_MS - Date.now()
        if (remaining <= 0) return setGateMode("setup-prompt")
        timerId = window.setTimeout(open, Math.min(remaining, 2_147_483_647))
      }
    }

    check()
    const onVisible = () => {
      if (document.visibilityState === "visible") check()
    }
    window.addEventListener("focus", check)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      if (timerId !== null) window.clearTimeout(timerId)
      window.removeEventListener("focus", check)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [hasPin, lastSignInAt, manualLock, mode, setGateMode, unlockedAt])
}

/** Where an unlock goes: the screen remembered for this tab, else the `?return=` the server put on the lock address. */
export function unlockDestination(search: string, remembered: string | null): string | null {
  return remembered ?? safeAdminReturnPath(new URLSearchParams(search).get("return"))
}
