import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { REFERENCE_CHANGE_LIMIT } from "./types"
import { SUBMITTED_EXPIRY_HOURS, describeHours, formatDeadline, paymentDeadline, submittedDeadline } from "./deadline"

describe("submittedDeadline", () => {
  it("is the submit time + 72h, and null when unknown or auto-cancel is off", () => {
    expect(submittedDeadline("2026-01-01T00:00:00Z", 24)?.toISOString()).toBe("2026-01-04T00:00:00.000Z")
    expect(submittedDeadline(null, 24)).toBeNull()
    expect(submittedDeadline("2026-01-01T00:00:00Z", 0)).toBeNull()
    expect(submittedDeadline("not a date", 24)).toBeNull()
  })
  it("stays in step with the SQL constant in expire_unpaid_orders (the source of truth)", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0096_payment_reference_changes.sql"), "utf8")
    expect(sql).toContain(`v_submitted_hours  constant int := ${SUBMITTED_EXPIRY_HOURS};`)
  })
})

describe("paymentDeadline", () => {
  it("is null when off", () => {
    expect(paymentDeadline("2026-01-01T00:00:00Z", 0)).toBeNull()
    expect(paymentDeadline("2026-01-01T00:00:00Z", -5)).toBeNull()
  })
  it("adds hours to creation", () => {
    expect(paymentDeadline("2026-01-01T00:00:00Z", 24)?.toISOString()).toBe("2026-01-02T00:00:00.000Z")
  })
  it("uses updatedAt when later than createdAt (e.g. after a rejected UTR)", () => {
    expect(paymentDeadline("2026-01-01T00:00:00Z", 24, "2026-01-02T06:00:00Z")?.toISOString()).toBe("2026-01-03T06:00:00.000Z")
  })
})

describe("describeHours", () => {
  it.each([
    [1, "1 hour"],
    [2, "2 hours"],
    [24, "24 hours"],
    [36, "36 hours"],
    [48, "2 days"],
    [72, "3 days"],
    [50, "50 hours"],
  ])("%i -> %s", (h, s) => expect(describeHours(h)).toBe(s))
})

describe("formatDeadline", () => {
  it("renders in India time regardless of machine zone", () => {
    expect(formatDeadline(new Date("2026-11-06T11:11:00Z"))).toMatch(/6 Nov.*4:41\s?pm/i)
  })
})

describe("REFERENCE_CHANGE_LIMIT", () => {
  it("matches the limit enforced in SQL (submit_payment, migration 0096)", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0096_payment_reference_changes.sql"), "utf8")
    expect(sql).toContain(`jsonb_array_length(v_hist) >= ${REFERENCE_CHANGE_LIMIT}`)
  })
})
