"use client"

import { useRouter } from "next/navigation"
import { useCallback, useTransition } from "react"
import { toast } from "sonner"
import { applyClientSignOut } from "@/components/shared/auth-listener"
import { useBlockWhile, useBusySuccess } from "@/components/shared/busy-overlay"
import { signOutAdmin } from "@/features/auth/actions"
import { useToastAfter } from "@/hooks/use-toast-after"
import { suspendDrafts } from "@/lib/draft-storage"
import { getBrowserSupabase } from "@/lib/supabase/client"

/** Admin sign-out shared by the account menu and the PIN lock screen. `onDone` runs after a successful sign-out. */
export function useAdminSignOut(onDone?: () => void) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  useBlockWhile(pending)
  const showSuccess = useBusySuccess()
  const later = useToastAfter(pending)

  const signOut = useCallback(() => {
    startTransition(async () => {
      try {
        const res = await signOutAdmin()
        if (!res.ok) {
          toast.error(res.error ?? "Couldn't sign out. Please try again.")
          return
        }
        suspendDrafts() // unsaved admin form drafts must not outlive the session
        applyClientSignOut()
        await getBrowserSupabase()?.auth.signOut({ scope: "local" })
        onDone?.()
        showSuccess("Signed out")
        later(() => toast.success("Signed out"))
        router.replace(res.data.redirectTo)
      } catch {
        toast.error("Couldn't sign out. Please try again.")
      }
    })
  }, [later, onDone, router, showSuccess])

  return { signOut, pending }
}
