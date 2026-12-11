import "server-only"
import { after } from "next/server"

/**
 * Schedules slow, best-effort work (SMTP emails, storage orphan cleanup, reconciliation logs)
 * to run after the HTTP response is sent using Next.js `after()`.
 * Outside a Next.js request scope (e.g., unit tests), falls back to running the task directly
 * while still swallowing uncaught errors so callers stay non-blocking and tests stay deterministic.
 */
export function runInBackground(task: () => Promise<unknown> | unknown): Promise<void> {
  const safeTask = async () => {
    try {
      await task()
    } catch {
      // Best-effort background work: errors are handled or logged inside the task itself.
    }
  }
  try {
    if (typeof after === "function") {
      after(safeTask)
      return Promise.resolve()
    }
  } catch {
    // Called outside a Next.js request scope (e.g., Vitest): run inline so assertions observe side effects.
  }
  return safeTask()
}
