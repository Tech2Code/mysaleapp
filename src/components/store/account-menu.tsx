"use client"

import { LogOutIcon, MapPinIcon, PackageIcon, SettingsIcon, UserIcon, UserRoundIcon } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { Skeletonize } from "@/components/shared/skeletonize"
import { applyClientSignOut } from "@/components/shared/auth-listener"
import { useBlockWhile, useBusySuccess } from "@/components/shared/busy-overlay"
import { signOutCustomer } from "@/features/auth/actions"
import { useToastAfter } from "@/hooks/use-toast-after"
import { Suspense, useEffect, useState, useTransition } from "react"
import { toast } from "sonner"
import { getBrowserSupabase } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { loginHref } from "@/lib/safe-redirect"
import { useAuth } from "@/store/auth"
import styles from "./store-widgets.module.css"

function PathnameSync({ onLocation }: { onLocation: (href: string) => void }) {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  useEffect(() => {
    onLocation(loginHref(pathname, search))
  }, [pathname, search, onLocation])
  return null
}

export function AccountMenu() {
  const { user, ready, verified } = useAuth()
  const router = useRouter()
  const [loginTo, setLoginTo] = useState("/login")
  const [askSignOut, setAskSignOut] = useState(false)
  const [signingOut, startSignOut] = useTransition()
  useBlockWhile(signingOut)
  const showSuccess = useBusySuccess()
  const later = useToastAfter(signingOut)

  // Signed-in but name/avatar not confirmed by the server yet: neutral placeholder, never a stale letter.
  if (!ready || (user && !verified)) {
    return (
      <Skeletonize label="Loading account">
        <span className={styles.skeletonAvatar}>
          <UserRoundIcon className={styles.userIconSvg} />
        </span>
      </Skeletonize>
    )
  }

  const signOut = () =>
    startSignOut(async () => {
      try {
        const res = await signOutCustomer()
        if (!res.ok) {
          toast.error(res.error ?? "Couldn't sign out. Please try again.")
          return
        }
        applyClientSignOut()
        await getBrowserSupabase()?.auth.signOut({ scope: "local" })
        setAskSignOut(false)
        showSuccess("Signed out")
        later(() => toast.success("Signed out successfully"))
        router.replace("/")
      } catch {
        toast.error("Couldn't sign out. Please try again.")
      }
    })

  return (
    <>
      <Suspense fallback={null}>
        <PathnameSync onLocation={setLoginTo} />
      </Suspense>
      {user ? (
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(styles.menuTrigger, styles.menuTriggerSignedIn)} aria-label="Account menu">
            {user.avatarUrl ? (
              <Image src={user.avatarUrl} alt="" width={36} height={36} sizes="36px" className={styles.avatarImg} />
            ) : (
              <span className={styles.avatarInitial}>{user.name.charAt(0).toUpperCase()}</span>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={styles.menuDropdown}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className={styles.userLabelGroup}>
                <span className={styles.userNameText}>{user.name}</span>
                <span className={styles.userEmailText}>{user.email}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/account/orders")}>
              <PackageIcon /> My orders
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/account/profile")}>
              <UserIcon /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/account/profile?tab=addresses")}>
              <MapPinIcon /> Addresses
            </DropdownMenuItem>
            <DropdownMenuItem className={styles.mobileOnlyItem} onClick={() => router.push("/account/profile?tab=settings")}>
              <SettingsIcon /> Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setAskSignOut(true)}>
              <LogOutIcon /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        // Guests go straight to the login page (no one-item dropdown); theme lives in the menu sheet / header toggle.
        <Link
          href={loginTo}
          aria-label="Sign in"
          className={cn(styles.menuTrigger, buttonVariants({ variant: "ghost", size: "icon" }), styles.menuTriggerGuest)}
        >
          <UserRoundIcon className={styles.userIconSvg} />
        </Link>
      )}
      <ConfirmDialog
        open={askSignOut}
        onOpenChange={(o) => !signingOut && setAskSignOut(o)}
        title="Sign out?"
        description="You can sign in again any time. Items in your cart stay on this device."
        confirmLabel="Sign out"
        pending={signingOut}
        onConfirm={signOut}
      />
    </>
  )
}
