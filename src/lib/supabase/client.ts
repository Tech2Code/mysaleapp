"use client"

import { createBrowserClient } from "@supabase/ssr"
import type { SupabaseClient } from "@supabase/supabase-js"
import { authAreaForPath, authCookieOptions, isSupabaseConfigured, supabaseConfig, type AuthArea } from "./config"

const clients: Partial<Record<AuthArea, SupabaseClient>> = {}

/**
 * Browser client (one per login area, see `AuthArea`): `/admin/*` pages use the admin session,
 * everything else the customer session. Returns null in demo mode.
 */
export function getBrowserSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null
  const area = authAreaForPath(typeof window === "undefined" ? "/" : window.location.pathname)
  const cookieOptions = authCookieOptions(area)
  clients[area] ??= createBrowserClient(supabaseConfig.url, supabaseConfig.anonKey, {
    isSingleton: false,
    ...(cookieOptions ? { cookieOptions } : {}),
  })
  return clients[area] ?? null
}
