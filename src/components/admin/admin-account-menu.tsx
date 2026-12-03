"use client"

import { LockIcon, LogOutIcon, SettingsIcon, ShieldCheckIcon, UserRoundCogIcon } from "lucide-react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { applyClientSignOut } from "@/components/shared/auth-listener"
import { useBlockWhile, useBusySuccess } from "@/components/shared/busy-overlay"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { ThemeSegmentedControl } from "@/components/shared/theme-toggle"
import { buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ADMIN_SESSION_MAX_AGE_MS, type AdminPinStatus } from "@/features/auth/account-schema"
import { signOutAdmin } from "@/features/auth/actions"
import { useAdminSignOut } from "@/hooks/use-admin-sign-out"
import { suspendDrafts } from "@/lib/draft-storage"
import { getBrowserSupabase } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { lockAdminNow, useAdminPinState } from "./admin-pin-sync"
import styles from "./admin-core.module.css"

export type AdminAccount = {
  name: string
  email: string
  avatarUrl: string | null
  lastSignIn: string | null
  lastSignInAt?: string | null
  pinStatus?: AdminPinStatus
}

/** Shortcut that locks the screen at once (Ctrl+L / Alt+L belong to the browser). */
const LOCK_SHORTCUT_LABEL = "Alt+Shift+L"

/** Who is signed in to the admin panel, plus quick links, the lock button/shortcut and 7-day Sign out. The PIN lock screen itself is `AdminPinGate`. */
export function AdminAccountMenu({ account }: { account: AdminAccount }) {
  const router = useRouter()
  const [expiring, startExpire] = useTransition()
  const [askSignOut, setAskSignOut] = useState(false)
  const { pinState } = useAdminPinState(account.pinStatus, account.lastSignInAt)
  const { signOut, pending: signingOut } = useAdminSignOut(() => setAskSignOut(false))
  useBlockWhile(expiring)
  const showSuccess = useBusySuccess()
  const pending = expiring || signingOut
  const initial = (account.name || account.email).charAt(0).toUpperCase()
  const canLock = pinState.mode === "enabled" && pinState.hasPin && !pinState.manualLock

  // 7-day hard session expiry
  useEffect(() => {
    if (!account.lastSignInAt) return
    const signedInAt = Date.parse(account.lastSignInAt)
    if (Number.isNaN(signedInAt)) return

    let expired = false
    let timerId: number | null = null

    const expireSession = () => {
      if (expired) return
      expired = true
      startExpire(async () => {
        const res = await signOutAdmin("session-expired")
        suspendDrafts() // unsaved admin form drafts must not outlive the session
        applyClientSignOut()
        await getBrowserSupabase()?.auth.signOut({ scope: "local" })
        showSuccess("Session expired")
        router.replace(res.ok ? res.data.redirectTo : "/admin/login?reason=session-expired")
      })
    }

    const checkExpiry = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId)
        timerId = null
      }
      const remaining = signedInAt + ADMIN_SESSION_MAX_AGE_MS - Date.now()
      if (remaining <= 0) {
        expireSession()
        return
      }
      timerId = window.setTimeout(expireSession, Math.min(remaining, 2_147_483_647))
    }

    checkExpiry()
    const onVisible = () => {
      if (document.visibilityState === "visible") checkExpiry()
    }
    window.addEventListener("focus", checkExpiry)
    document.addEventListener("visibilitychange", onVisible)

    return () => {
      if (timerId !== null) window.clearTimeout(timerId)
      window.removeEventListener("focus", checkExpiry)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [account.lastSignInAt, router, showSuccess])

  // Lock shortcut. `code` (not `key`) so it also works where Alt changes the typed letter (macOS).
  useEffect(() => {
    if (!canLock) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== "KeyL") return
      if (document.querySelector("[data-admin-pin-locked]")) return
      e.preventDefault()
      lockAdminNow(pinState.unlockedAt)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [canLock, pinState.unlockedAt])

  return (
    <>
      {canLock && (
        <button
          type="button"
          onClick={() => lockAdminNow(pinState.unlockedAt)}
          aria-label="Lock screen"
          title={`Lock screen (${LOCK_SHORTCUT_LABEL})`}
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), styles.topbarLockBtn)}
        >
          <LockIcon className={styles.icon18} aria-hidden />
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger className={styles.accountTriggerBtn} aria-label={`Account: ${account.email}`}>
          {account.avatarUrl ? (
            <Image src={account.avatarUrl} alt="" width={36} height={36} sizes="36px" className={styles.avatarImg} />
          ) : (
            <span className={styles.avatarInitial}>{initial}</span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={styles.accountDropdown}>
          <DropdownMenuGroup>
            <DropdownMenuLabel className={styles.accountLabelGroup}>
              <span className={styles.accountName}>{account.name}</span>
              <span className={styles.accountEmail}>{account.email}</span>
              <span className={styles.accountRolePill}>
                <ShieldCheckIcon className={styles.icon12} aria-hidden /> Administrator
              </span>
              {account.lastSignIn && <span className={styles.accountSignInTime}>Signed in {account.lastSignIn}</span>}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/admin/account")}>
            <UserRoundCogIcon /> My account & PIN
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/admin/settings")}>
            <SettingsIcon /> Store settings
          </DropdownMenuItem>
          {canLock && (
            <DropdownMenuItem onClick={() => lockAdminNow(pinState.unlockedAt)}>
              <LockIcon /> Lock screen now
              <DropdownMenuShortcut>{LOCK_SHORTCUT_LABEL}</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator className={styles.mobileOnlySep} />
          <div className={styles.mobileThemeSection}>
            <p className={styles.mobileThemeLabel}>Settings · Theme</p>
            <ThemeSegmentedControl />
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setAskSignOut(true)}>
            <LogOutIcon /> {pending ? "Signing out…" : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={askSignOut}
        onOpenChange={(o) => !pending && setAskSignOut(o)}
        title="Sign out?"
        description="You will need to sign in again with your email and password to use the admin panel."
        confirmLabel="Sign out"
        destructive
        pending={pending}
        onConfirm={signOut}
      />
    </>
  )
}
