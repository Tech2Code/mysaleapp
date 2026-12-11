import { describe, expect, it } from "vitest"
import { announcementPageForPath, DEFAULT_ANNOUNCEMENT_PAGES, parseAnnouncements, pickAnnouncement, type Announcement } from "./announcement"

const a = (id: string, pages: Announcement["pages"], enabled = true): Announcement => ({ id, text: `msg ${id}`, pages, enabled })

describe("announcement pages", () => {
  it("maps routes to page groups", () => {
    expect(announcementPageForPath("/")).toBe("home")
    expect(announcementPageForPath("/products/some-slug")).toBe("products")
    expect(announcementPageForPath("/category/mugs")).toBe("products")
    expect(announcementPageForPath("/wishlist")).toBe("products")
    expect(announcementPageForPath("/cart")).toBe("checkout")
    expect(announcementPageForPath("/checkout")).toBe("checkout")
    expect(announcementPageForPath("/order-placed")).toBe("checkout")
    expect(announcementPageForPath("/refund-policy")).toBe("info")
    expect(announcementPageForPath("/nope")).toBeNull()
  })
  it("defaults exclude the buying flow and account pages", () => {
    expect(DEFAULT_ANNOUNCEMENT_PAGES).not.toContain("checkout")
    expect(DEFAULT_ANNOUNCEMENT_PAGES).not.toContain("account")
  })
})

describe("announcements list", () => {
  it("drops malformed entries and unknown page ids", () => {
    const out = parseAnnouncements([{ id: "x", text: " Sale ", pages: ["home", "bogus"], enabled: true }, { text: "" }, null, 5])
    expect(out).toEqual([{ id: "x", text: "Sale", pages: ["home"], enabled: true }])
    expect(parseAnnouncements("nope")).toEqual([])
  })
  it("caps the list at 5", () => {
    expect(parseAnnouncements(Array.from({ length: 9 }, (_, i) => ({ id: `i${i}`, text: "t", pages: ["home"], enabled: true })))).toHaveLength(5)
  })
  it("shows the first enabled announcement that matches the page", () => {
    const list = [a("1", ["home"], false), a("2", ["home", "info"]), a("3", ["home"]), a("4", ["checkout"])]
    expect(pickAnnouncement(list, "home")?.id).toBe("2")
    expect(pickAnnouncement(list, "info")?.id).toBe("2")
    expect(pickAnnouncement(list, "checkout")?.id).toBe("4")
    expect(pickAnnouncement(list, "account")).toBeNull()
    expect(pickAnnouncement(list, null)).toBeNull()
  })
})
