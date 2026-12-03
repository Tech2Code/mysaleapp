import { describe, expect, it } from "vitest"
import { safeAdminReturnPath } from "./account-schema"

describe("safeAdminReturnPath (where the PIN unlock returns to)", () => {
  it("keeps admin screens with their filters", () => {
    expect(safeAdminReturnPath("/admin/orders?status=pending&q=asha")).toBe("/admin/orders?status=pending&q=asha")
    expect(safeAdminReturnPath("/admin/products/new")).toBe("/admin/products/new")
  })

  it("rejects anything that could leave the admin area", () => {
    for (const bad of [null, undefined, "", "/", "/admin", "/account/orders", "//evil.com", "https://evil.com/admin/x", "/admin/\\evil", "/admin/x?next=https://evil.com", "/admin/login", "/admin/login?reason=x", "/admin/lock-screen", "/admin/reset-password"]) {
      expect(safeAdminReturnPath(bad as string | null | undefined)).toBeNull()
    }
  })
})
