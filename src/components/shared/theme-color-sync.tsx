"use client"

import { useTheme } from "next-themes"
import { useEffect } from "react"

/** The server renders theme-color per OS scheme; this makes the browser bar follow the app's own Light/Dark choice. */
export function ThemeColorSync() {
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    if (!resolvedTheme) return
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    const want = resolvedTheme === "dark" ? "(prefers-color-scheme: dark)" : "(prefers-color-scheme: light)"
    const source = Array.from(metas).find((m) => m.getAttribute("media") === want)
    if (!source) return
    const color = source.content
    for (const m of metas) m.content = color
  }, [resolvedTheme])
  return null
}
