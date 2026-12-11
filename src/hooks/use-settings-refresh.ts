"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

/**
 * Settings (UPI ID, delivery fee, WhatsApp number...) reach the page through the root layout, so an open tab keeps the
 * values it loaded with. While a payment-sensitive screen is open, re-render the server tree whenever the tab comes
 * back into view and every `everyMs` while it stays visible, so a changed UPI ID or fee shows up within that time.
 */
export function useSettingsRefresh(everyMs = 45_000): void {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh()
    }
    const timer = window.setInterval(refresh, everyMs)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [router, everyMs])
}
