import { NextResponse } from "next/server"
import { lockAdminScreen } from "@/features/auth/account-actions"

/**
 * Locks the admin screen. This is a route handler on purpose, not a Server Action called from the client: Next.js
 * re-renders the current page after any Server Action that sets a cookie, and that refresh would redirect the page
 * under the lock screen (losing open dialogs and unsaved edits). A plain fetch leaves the page exactly as it is.
 */
// `Origin: null` (sandboxed frames) is not a URL: treat it as foreign instead of throwing a 500
function sameHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  const host = request.headers.get("host")
  if (!origin || !host || !sameHost(origin, host)) {
    return NextResponse.json({ ok: false, error: "Not authorised" }, { status: 403 })
  }
  const result = await lockAdminScreen()
  return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: { "Cache-Control": "no-store" } })
}
