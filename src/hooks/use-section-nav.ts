"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const PHONE_LAYOUT = "(max-width: 959.98px)"

function sectionFromUrl(valid: readonly string[]): string | null {
  const value = new URLSearchParams(window.location.search).get("section")
  return value && valid.includes(value) ? value : null
}

function writeSection(id: string | null, mode: "push" | "replace") {
  const url = new URL(window.location.href)
  if (id) url.searchParams.set("section", id)
  else url.searchParams.delete("section")
  const next = `${url.pathname}${url.search}${url.hash}`
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
  // Keep Next's own history state so its router stays in sync (no server round trip, no remount).
  if (mode === "push") window.history.pushState(window.history.state, "", next)
  else window.history.replaceState(window.history.state, "", next)
}

/**
 * Section hub for settings-style pages (list of sections + one open section). The open section lives in
 * `?section=`, and the server passes it in as `initial`, so a refresh renders the right screen on the
 * server: nothing flashes, nothing waits for JavaScript. The page only toggles `data-detail="open|closed"`
 * on its root; CSS decides what a phone shows (list or section) and desktop always shows both.
 * On a phone, opening a section adds a history entry so the Back button returns to the list.
 */
export function useSectionNav<T extends string>(sections: readonly T[], fallback: T, initial?: string | null) {
  const initialValid = initial && (sections as readonly string[]).includes(initial) ? (initial as T) : null
  const [activeSection, setActiveSection] = useState<T>(initialValid ?? fallback)
  const [detailOpen, setDetailOpen] = useState(initialValid !== null)
  const [prevInitial, setPrevInitial] = useState<T | null>(initialValid)
  const openRef = useRef(detailOpen)
  const pushed = useRef(false)
  const validRef = useRef<readonly string[]>(sections)

  // A link to this same page with another ?section= (the page stays mounted) must move the screen too.
  if (initialValid !== prevInitial) {
    setPrevInitial(initialValid)
    if (initialValid) {
      setActiveSection(initialValid)
      setDetailOpen(true)
    } else {
      setDetailOpen(false)
    }
  }

  useEffect(() => {
    openRef.current = detailOpen
  }, [detailOpen])

  // Browser / hardware Back and Forward.
  useEffect(() => {
    const onPop = () => {
      const fromUrl = sectionFromUrl(validRef.current)
      if (fromUrl) {
        setActiveSection(fromUrl as T)
        setDetailOpen(true)
      } else {
        pushed.current = false
        setDetailOpen(false)
      }
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const select = useCallback((id: T) => {
    const onPhone = window.matchMedia(PHONE_LAYOUT).matches
    const opening = onPhone && !openRef.current
    setActiveSection(id)
    setDetailOpen(true)
    openRef.current = true
    if (opening) pushed.current = true
    writeSection(id, opening ? "push" : "replace")
  }, [])

  const closeDetail = useCallback(() => {
    setDetailOpen(false)
    openRef.current = false
    if (pushed.current) {
      pushed.current = false
      window.history.back()
      return
    }
    writeSection(null, "replace")
  }, [])

  return { activeSection, detailOpen, select, closeDetail }
}
