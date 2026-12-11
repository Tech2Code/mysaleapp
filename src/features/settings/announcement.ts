/** Where the announcement banner can show. Pure and client-safe (used by the admin form and the banner itself). */
export const ANNOUNCEMENT_PAGES = [
  { id: "home", label: "Home page" },
  { id: "products", label: "Products, categories & wishlist" },
  { id: "info", label: "About, Contact, FAQ & policies" },
  { id: "account", label: "Login, account & order tracking" },
  { id: "checkout", label: "Cart, checkout & order confirmation" },
] as const

export type AnnouncementPage = (typeof ANNOUNCEMENT_PAGES)[number]["id"]

export const ANNOUNCEMENT_PAGE_IDS = ANNOUNCEMENT_PAGES.map((p) => p.id) as [AnnouncementPage, ...AnnouncementPage[]]

/** Browsing pages only: a banner distracts on the buying flow (cart, checkout) and on account pages. */
export const DEFAULT_ANNOUNCEMENT_PAGES: AnnouncementPage[] = ["home", "products", "info"]

export const MAX_ANNOUNCEMENTS = 5

/** One banner message. The first enabled one whose `pages` include the current page group is shown. */
export type Announcement = { id: string; text: string; pages: AnnouncementPage[]; enabled: boolean }

const isPageId = (x: unknown): x is AnnouncementPage => ANNOUNCEMENT_PAGE_IDS.includes(x as AnnouncementPage)

/** Reads the stored jsonb defensively: anything malformed is dropped instead of breaking the storefront. */
export function parseAnnouncements(raw: unknown): Announcement[] {
  if (!Array.isArray(raw)) return []
  const out: Announcement[] = []
  for (const x of raw) {
    if (out.length >= MAX_ANNOUNCEMENTS) break
    if (!x || typeof x !== "object") continue
    const r = x as Record<string, unknown>
    const text = typeof r.text === "string" ? r.text.trim() : ""
    if (!text) continue
    out.push({
      id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : `a${out.length}`,
      text,
      pages: Array.isArray(r.pages) ? r.pages.filter(isPageId) : DEFAULT_ANNOUNCEMENT_PAGES,
      enabled: r.enabled !== false,
    })
  }
  return out
}

/** The banner for this page group, or null. Earlier items win when several match. */
export function pickAnnouncement(list: Announcement[], page: AnnouncementPage | null): Announcement | null {
  return page ? (list.find((a) => a.enabled && a.pages.includes(page)) ?? null) : null
}

export function announcementPageForPath(pathname: string): AnnouncementPage | null {
  if (pathname === "/") return "home"
  const first = pathname.split("/")[1]
  switch (first) {
    case "products":
    case "category":
    case "wishlist":
      return "products"
    case "login":
    case "account":
    case "track":
      return "account"
    case "about":
    case "contact":
    case "faq":
    case "privacy":
    case "terms":
    case "refund-policy":
      return "info"
    case "cart":
    case "checkout":
    case "order-placed":
      return "checkout"
    default:
      return null
  }
}
