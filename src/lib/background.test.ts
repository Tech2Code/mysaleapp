import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const afterMock = vi.hoisted(() => vi.fn())
vi.mock("next/server", () => ({
  after: afterMock,
}))

import { runInBackground } from "./background"

describe("runInBackground", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("schedules slow work via Next.js after() without blocking the caller", async () => {
    let scheduled: (() => Promise<void>) | null = null
    afterMock.mockImplementation((cb: () => Promise<void>) => {
      scheduled = cb
    })

    let ran = false
    await runInBackground(async () => {
      ran = true
    })

    expect(afterMock).toHaveBeenCalledOnce()
    expect(ran).toBe(false)
    expect(scheduled).toBeTypeOf("function")
    await scheduled!()
    expect(ran).toBe(true)
  })

  it("falls back to inline execution when after() throws outside a request scope", async () => {
    afterMock.mockImplementation(() => {
      throw new Error("after was called outside a request scope")
    })

    let ran = false
    await runInBackground(async () => {
      ran = true
    })

    expect(ran).toBe(true)
  })

  it("swallows errors inside best-effort background tasks so they never crash callers", async () => {
    afterMock.mockImplementation(() => {
      throw new Error("outside request")
    })

    await expect(
      runInBackground(async () => {
        throw new Error("smtp timeout")
      })
    ).resolves.toBeUndefined()
  })
})
