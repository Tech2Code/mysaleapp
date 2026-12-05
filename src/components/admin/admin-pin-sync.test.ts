import { describe, expect, it } from "vitest"
import { unlockDestination } from "./admin-pin-sync"

describe("unlockDestination", () => {
  it("uses the screen remembered for this tab first", () => {
    expect(unlockDestination("?return=%2Fadmin%2Fproducts", "/admin/orders")).toBe("/admin/orders")
  })
  it("falls back to the server's ?return= (page was redirected to the lock address while open)", () => {
    expect(unlockDestination("?return=%2Fadmin%2Forders%3Fstatus%3Dpending", null)).toBe("/admin/orders?status=pending")
  })
  it("never follows an unsafe target", () => {
    expect(unlockDestination("?return=https%3A%2F%2Fevil.test", null)).toBeNull()
    expect(unlockDestination("?return=%2F%2Fevil.test", null)).toBeNull()
    expect(unlockDestination("", null)).toBeNull()
  })
})
