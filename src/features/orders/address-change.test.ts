import { describe, expect, it } from "vitest"
import { mapAddressChange } from "./address-change"
import { decideAddressChangeSchema, requestAddressChangeSchema, withdrawAddressChangeSchema } from "./schema"

const customer = { name: "Asha Rao", phone: "9876543210", address: "12 MG Road, Indiranagar", city: "Bengaluru", state: "Karnataka", pincode: "560038", note: "" }

describe("mapAddressChange", () => {
  it("maps the DB row to the request the UI shows", () => {
    expect(
      mapAddressChange({
        id: "r1", status: "requested", customer_name: "Asha Rao", phone: "9876543210", address: "12 MG Road", city: "Bengaluru, Karnataka",
        pincode: "560038", note: null, admin_note: null, created_at: "2026-12-02T10:00:00Z", decided_at: null,
      })
    ).toEqual({
      id: "r1", status: "requested", name: "Asha Rao", phone: "9876543210", address: "12 MG Road", city: "Bengaluru, Karnataka",
      pincode: "560038", note: null, adminNote: null, createdAt: "2026-12-02T10:00:00Z", decidedAt: null,
    })
  })
})

describe("address change schemas", () => {
  it("accepts a valid request and rejects a bad pincode", () => {
    expect(requestAddressChangeSchema.safeParse({ code: "KK-AB12CD", customer }).success).toBe(true)
    expect(requestAddressChangeSchema.safeParse({ code: "KK-AB12CD", customer: { ...customer, pincode: "12" } }).success).toBe(false)
  })
  it("needs an uuid to withdraw", () => {
    expect(withdrawAddressChangeSchema.safeParse({ requestId: "nope" }).success).toBe(false)
    expect(withdrawAddressChangeSchema.safeParse({ requestId: crypto.randomUUID() }).success).toBe(true)
  })
  it("caps the rejection reason", () => {
    const requestId = crypto.randomUUID()
    expect(decideAddressChangeSchema.safeParse({ requestId, approve: false, note: "x".repeat(301) }).success).toBe(false)
    expect(decideAddressChangeSchema.safeParse({ requestId, approve: true }).success).toBe(true)
  })
})

describe("buildAddressChangeDecisionMessage", () => {
  const shop = { shopName: "Kalakriti", whatsappNumber: "919999999999" }
  it("tells the customer the new address on approval", async () => {
    const { buildAddressChangeDecisionMessage } = await import("./whatsapp")
    const msg = buildAddressChangeDecisionMessage(shop, { orderCode: "KK-AB12CD", customerName: "Asha", approved: true, address: "12 MG Road, Bengaluru - 560038" })
    expect(msg).toContain("Approved")
    expect(msg).toContain("12 MG Road, Bengaluru - 560038")
    expect(msg).not.toContain("Reason:")
  })
  it("gives the reason and the unchanged address on rejection", async () => {
    const { buildAddressChangeDecisionMessage } = await import("./whatsapp")
    const msg = buildAddressChangeDecisionMessage(shop, { orderCode: "KK-AB12CD", customerName: "Asha", approved: false, note: "Parcel already packed" })
    expect(msg).toContain("couldn't change")
    expect(msg).toContain("Reason: Parcel already packed")
    expect(msg).toContain("address it already has")
  })
})

describe("address change request limit", () => {
  it("is 3 per order and the SQL twin (migration 0087) uses the same number", async () => {
    const { readFileSync } = await import("node:fs")
    const { ADDRESS_CHANGE_REQUEST_LIMIT } = await import("./address-change")
    const sql = readFileSync(new URL("../../../supabase/migrations/0087_address_request_limit.sql", import.meta.url), "utf8")
    const m = sql.match(/count\(\*\) from public\.address_change_requests r where r\.order_id = v_order\.id\) >= (\d+)/)
    expect(ADDRESS_CHANGE_REQUEST_LIMIT).toBe(3)
    expect(Number(m?.[1])).toBe(ADDRESS_CHANGE_REQUEST_LIMIT)
  })
})
