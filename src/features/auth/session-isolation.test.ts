import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  signOut: vi.fn<(options?: unknown) => Promise<{ error: null }>>(async () => ({ error: null })),
  deleted: [] as string[],
}))
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: vi.fn(async () => ({ auth: { signOut: mocks.signOut } })) }))
vi.mock("@/lib/supabase/config", async (orig) => ({ ...(await orig<typeof import("@/lib/supabase/config")>()), isSupabaseConfigured: true }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ delete: (name: string) => mocks.deleted.push(name), get: () => undefined, set: vi.fn() })),
}))
vi.mock("@/features/security/rate-limit", () => ({ RATE_LIMIT_MESSAGE: "Too many attempts.", limited: vi.fn(async () => false) }))

import { signOutAdmin, signOutCustomer } from "./actions"

const SRC = join(__dirname, "..", "..")
const read = (p: string) => readFileSync(join(SRC, p), "utf8")

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : []
  })
}

describe("admin / customer session isolation", () => {
  beforeEach(() => {
    mocks.signOut.mockClear()
    mocks.deleted.length = 0
  })

  it("never signs out with the implicit default scope (it would revoke the other area's session of the same user)", () => {
    const offenders = sourceFiles(SRC).filter((f) => /auth\.signOut\(\s*\)/.test(readFileSync(f, "utf8")))
    expect(offenders).toEqual([])
  })

  it("customer sign-out ends only this session and deletes only customer cookies", async () => {
    await signOutCustomer()
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" })
    expect(mocks.deleted.length).toBeGreaterThan(0)
    expect(mocks.deleted.filter((c) => /admin|kk_pw_reset/.test(c))).toEqual([])
  })

  it("admin sign-out ends only this session and deletes only admin cookies", async () => {
    await signOutAdmin()
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" })
    expect(mocks.deleted.length).toBeGreaterThan(0)
    expect(mocks.deleted.filter((c) => /kk_cust|customer|kk_acct/.test(c))).toEqual([])
  })

  it("admin pages never write the storefront stores", () => {
    const src = read("components/shared/auth-listener.tsx")
    for (const fn of ["applyClientSignIn", "applyClientSignOut", "applyClientProfileUpdate", "handleSessionChange"]) {
      const body = src.split(`function ${fn}(`)[1].slice(0, 400)
      expect(body, fn).toContain("inAdminArea()")
    }
  })
})
