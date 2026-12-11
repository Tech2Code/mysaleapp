"use client"

import { ThemeProvider } from "next-themes"
import type { ReactNode } from "react"
import { Toaster } from "@/components/ui/sonner"
import { ThemeColorSync } from "./theme-color-sync"

/**
 * Light/Dark is stored per area: the admin panel and the storefront keep SEPARATE choices (`theme-admin` vs `theme`), because one
 * browser can have both open and the owner picking Dark in the panel must not turn customers' pages dark. It is mounted by each area's
 * layout (not the root Providers) so it needs no URL data, which would break prerendering under Cache Components.
 * next-themes ignores a nested provider, so never nest two ThemeAreas.
 */
export function ThemeArea({ area, children }: { area: "admin" | "store"; children: ReactNode }) {
  return (
    <ThemeProvider storageKey={area === "admin" ? "theme-admin" : "theme"} attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
      <Toaster position="top-right" richColors closeButton />
      <ThemeColorSync />
    </ThemeProvider>
  )
}
