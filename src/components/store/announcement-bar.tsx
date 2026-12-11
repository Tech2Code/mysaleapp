"use client"

import { MegaphoneIcon, XIcon } from "lucide-react"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useSyncExternalStore } from "react"
import { announcementPageForPath, pickAnnouncement, type Announcement } from "@/features/settings/announcement"
import styles from "./announcement-bar.module.css"

const DISMISS_KEY = "bb-announcement-dismissed"
const DISMISS_EVENT = "bb-announcement-dismissed-change"

function subscribe(onChange: () => void) {
  window.addEventListener(DISMISS_EVENT, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(DISMISS_EVENT, onChange)
    window.removeEventListener("storage", onChange)
  }
}

const readDismissed = () => {
  try {
    return localStorage.getItem(DISMISS_KEY)
  } catch {
    return null
  }
}

/**
 * Top banner. Shows the first enabled announcement chosen for the current page (Admin → Settings → Announcements).
 * A visitor can close it; that is remembered per message, so a new announcement shows again.
 * While it is on screen it publishes its visible height as `--announcement-h` on <html> so fixed UI that sits below the header
 * (toasts, anything new that is pinned to the top) can add it to its offset. Always use `var(--announcement-h, 0px)` for that.
 */
export function AnnouncementBar({ announcements }: { announcements: Announcement[] }) {
  const page = announcementPageForPath(usePathname())
  const dismissedText = useSyncExternalStore(subscribe, readDismissed, () => null)
  const picked = pickAnnouncement(announcements, page)
  const visible = Boolean(picked) && dismissedText !== picked?.text
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = document.documentElement
    const el = ref.current
    if (!visible || !el) {
      root.style.removeProperty("--announcement-h")
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      root.style.setProperty("--announcement-h", `${Math.max(0, Math.round(el.getBoundingClientRect().bottom))}px`)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      root.style.removeProperty("--announcement-h")
    }
  }, [visible, picked?.id])

  if (!picked || !visible) return null

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, picked.text)
    } catch {}
    window.dispatchEvent(new Event(DISMISS_EVENT))
  }

  return (
    <div ref={ref} role="status" data-slot="announcement-bar" className={styles.announcementBanner}>
      <span className={styles.bannerContent}>
        <MegaphoneIcon className={styles.bannerIcon} aria-hidden />
        {picked.text}
      </span>
      <button type="button" onClick={dismiss} aria-label="Dismiss announcement" className={styles.dismissBtn}>
        <XIcon className={styles.dismissIcon} aria-hidden />
      </button>
    </div>
  )
}
