# UI patterns (moved from CLAUDE.md)

Mandatory rules for storefront and admin UI. CLAUDE.md points here; read this before UI work.

## UI patterns to reuse (don't re-invent per page)

- **Admin forms save with `StickySaveBar`** (`components/admin/sticky-save-bar.tsx`): last child of the `<form>`, spans the whole page, shows "unsaved changes". Never put Save/Cancel inside one side column.
- **Dialog / Popup actions with `router.refresh()` must use `useToastAfter(pending)`** (`hooks/use-toast-after.ts`): When a dialog or confirmation modal submits a server action inside `startTransition(async () => { ... })` alongside `useBlockWhile(pending)` and `router.refresh()`, **never** call `toast.success(...)` directly inside the transition (because `sonner` fires outside React's transition while `pending` stays `true` until `router.refresh()` finishes, causing the toast to appear BEFORE the popup closes). Always wire `const later = useToastAfter(pending)` and wrap both the dialog close state update and the toast inside `later(() => { setOpen(false); toast.success("..."); })` right before `router.refresh()`.
- **Loading feedback = `RouteProgress`** (`components/shared/route-progress.tsx`): a thin top bar that starts on any in-app link click automatically. For `useTransition` work (filters, tabs, search) call `useProgressWhile(pending)`. Never fade/dim the page (`opacity-*`) while loading.
- **Loading skeletons are derived, never hand-built.** A skeleton is the REAL page rendered with placeholder data inside `<Skeletonize>` (`components/shared/skeletonize.tsx`; CSS in `globals.css` turns every text run, icon, image and control into a muted block of the same size), so it can't drift from the UI. To give a page a skeleton:
  1. Put the page's markup in a view component that takes props (`components/{admin,store,account}/…-view.tsx`); the page only fetches and renders `<XView data={…} />`. A new UI element goes inside the view and gets its skeleton for free.
  2. Add the entity's placeholder data to `features/<feature>/placeholders.ts` (typed, so `tsc` forces you to update it when the type grows).
  3. Add `loading.tsx` next to the page: `<Skeletonize><XView {...placeholders} /></Skeletonize>`. Busy states inside client components do the same (`pending ? <Skeletonize><Table rows={placeholders}/></Skeletonize> : children`); a component whose content lives in the browser (cart, wishlist) takes a `preview` prop and wraps itself in `<Skeletonize>` until hydrated.
  - Never write skeleton markup (`<Skeleton>`, `animate-pulse bg-muted`, `h-*`/`w-*` blocks, `fallback={<div…>}`). `src/app/loading-contract.test.ts` fails if a dynamic page has no own `loading.tsx`, if a `loading.tsx` contains raw markup/classes or doesn't reuse the page's view, or if hand-built skeletons appear anywhere. Every dynamic admin or store page needs its own `loading.tsx`; in dynamic `[param]` pages (`[slug]`, `[id]`, `[code]`), `await params` must be read inside an inner async component wrapped in `<Suspense fallback={<Loading />}>` so PPR / refresh never blocks on an uncached param promise.
  - **A parent `loading.tsx` also wraps every child route**, so it flashes before the child's own skeleton. If a segment has nested pages (`products/[slug]`, `orders/[code]`, `profile/personal`), put its own `page.tsx` + `loading.tsx` in a route group (`products/(list)/`, `orders/(list)/`, `profile/(hub)/`). Enforced by `loading-contract.test.ts`.
  - **Skeleton placeholders are prerendered at build time**, so they must not feed random/time values into client code. `useFieldArray` (react-hook-form) gives every row `crypto.randomUUID()`, which Cache Components rejects (`next build` fails with "unstable value in a Client Component"; `tsc`/lint can't see it). Hence `products/[id]/loading.tsx` passes `specs: []`. Always run `npm run build` after touching a `loading.tsx` or a form view.
  - Opt-outs inside a view: `data-skeleton-block` makes an element one block; real text stays hidden, so keep placeholder strings realistic in length.
- **Never leave a column empty on wide screens.** Use a two-column CSS Grid in the component's `.module.css` (`grid-template-columns: repeat(2, minmax(0, 1fr))`) or a main + side layout, and keep the side column short.
- **Catalog Pagination (`<Pagination />`)**: Reusable client pagination lives in `src/components/shared/pagination.tsx` + `src/components/shared/pagination.module.css`. `ProductBrowser` (`src/components/store/product-browser.tsx`) displays `PRODUCTS_PER_PAGE = 12` products per page, syncs `?page=` with the URL, resets to page `1` when search/category/sort changes, and automatically hides `<Pagination />` when `totalPages <= 1` (`<= 12` matching products).
- Button heights match inputs: default = `40px` (admin, `fieldSize="md"`), `size="lg"` = `44px` (storefront). Don't hand-set conflicting heights on buttons that sit next to fields.
- A payment status must be shown with `paymentDisplay()` / `<PaymentBadge orderStatus>` so a cancelled order never says "awaiting payment".
- Order extra charges (fragile/oversized handling tier once per order + heavy-parcel weight slabs) are computed from product `shipping_class` and `weight_grams` (`features/orders/pricing.ts` and `create_order` in migration 0046), never multiplied per item quantity, and are always shown with a clear label and reason.
- **Auth callback `?code=` guard (`proxy.ts` & `auth-listener.tsx`)**: Only forward `?code=` or `?token_hash=` to `/auth/callback` when `pathname === "/"` (Supabase's Site URL root fallback). Never intercept `?code=` on `/order-placed?code=...` or `/track?code=...`, where `code` is an order code.


## Scroll position after a change (never leave the reader at the bottom)

- When an action swaps a tall panel for a short one (pay form → "we're verifying", Cancel button → notice) or a filter shortens a list, the page shrinks and the browser leaves the reader at the bottom. Handle it every time:
  - After a server action changes what a panel shows, call `useRevealOnChange(key)` (`hooks/use-reveal-on-change.ts`) with a value that changes with the result (a status). It scrolls to the nearest `data-reveal-top` region, else to the page top. Already used in `PaymentPanel`, `CancelOrder`, `RequestReturn`.
  - Filters/sort/search above a list (`ProductBrowser`): after the list changes, scroll the list start back under the sticky bar (see the `useLayoutEffect` there). Do NOT add a `min-h` to the list: it leaves a blank gap under a short result.
- Any new "submit, then the screen changes" flow must do this. Check at 360px with the page scrolled to the bottom.


## Scroll position on navigation (a new page always opens at the top, back restores position)

- **Symptom this prevents:** a page opened from a link landing halfway down, or pressing Back returning to the top banner (`y = 0`) instead of the clicked product tile.
- **`<ScrollReset />`** (`components/shared/scroll-reset.tsx`, rules in `lib/scroll-reset.ts`, tested in `lib/scroll-reset.test.ts`) is mounted once globally in `Providers` (`components/shared/providers.tsx`).
  - The outer `ScrollReset` component never calls `usePathname()` or `useSearchParams()` (so it never suspends during PPR/SSR) and registers `popstate` (capture), `window.navigation` (`traverse`), `scroll`, `pointerdown`, and `click` listeners inside `useInsertionEffect` — guaranteeing our `popstate` listener runs BEFORE Next.js `Router`'s `useEffect` `popstate` handler.
  - The inner `ScrollResetCommitWatcher` mounts on the client via `useSyncExternalStore` and tracks `usePathname()`.
  - Scroll positions are saved per route in memory and `sessionStorage` (`agy:scroll:<url>`). Forward navigations reset to `top: 0`; browser Back/Forward and `[data-back-link]` / parent-route back links call `holdAtPosition(savedY)` (250 ms quiet window, 2500 ms cap) so the exact scroll position is restored and held across `<Suspense>` streaming and `<Activity>` transitions.
- **Never move the scroll from an effect that runs on mount.** `scrollTo` / `scrollBy` / `scrollIntoView` are only for a real change the reader caused (a filter, an action result): use `revealTop()` / `useRevealOnChange(key)`, or the `ProductBrowser` pattern.
- **A "first run" flag (`useRef(true)`) is not a guard.** React Strict Mode and Next's hidden-page cache (Cache Components keeps old pages mounted and re-runs their effects when they are shown again) run effects again with nothing changed. Compare against the last value instead (`lastFilters` in `ProductBrowser`).
- To watch the page height use `document.body` (and `document.documentElement`).
- Don't add `scroll-behavior: smooth` tricks per page: `html` has `scroll-smooth` + `data-scroll-behavior="smooth"` so Next turns smooth scrolling off during route changes. Programmatic scrolls that must be instant pass `behavior: "instant"`.


## Product photos

Always render photos with `ProductImage` (`components/store/product-image.tsx`, client component): alt text is transparent while the photo downloads (no broken-image look, the parent's `bg-muted` shows) and a failed photo falls back to the gradient tile. Never use a raw `next/image` for product photos. Don't gate visibility on `onLoad` (an image that finished before hydration never fires it).


## Layout, sticky and alignment rules

- **Sticky elements** use the utilities in `globals.css`, never a hand-written `top-*`: `sticky-store` (under the store header), `sticky-store-flush` (filter bars), `sticky-admin` (under the admin top bar). Header heights come from `--store-header-h` / `--admin-topbar-h`; change them there only.
- **Horizontal chip/thumbnail rows** use `scroll-row` (adds padding so rings and shadows are not clipped).
- **No blank space.** Side-by-side cards sit in a grid that stretches (`items-stretch`, last card `flex-1`), or in `xl:columns-2` with `break-inside-avoid` when heights differ (see the settings form).
- Rows that must align (sidebar links, chips, buttons next to fields) get a fixed height plus `leading-none`; icon-only boxes use `grid place-items-center`.


## Dark mode

Use theme CSS variables only (`var(--background)`, `var(--card)`, `var(--foreground)`, `var(--muted)`, `var(--border)`, `var(--success-solid)`…). A fill that carries white text must use a `*-solid` variable (same dark shade in both themes). Never hard-code `#ffffff` / `#000000` for page surfaces except for a QR code frame or a brand logo.


## Form spacing and typography

- **Errors never move the layout.** `FieldShell` reserves a strip under every field and draws the error absolutely inside it (`11px`). So stacks of fields use `FIELD_STACK` (`styles.fieldStack` in `form.module.css`, `gap: 6px`) and grids use `FIELD_GRID` (`styles.fieldGrid` in `form.module.css`, `column-gap: 16px; row-gap: 6px`), not bigger gaps. Filters and search boxes that never show errors pass `noErrorSpace` (pill fields do it automatically). Keep validation messages short (about 45 characters or less) so they fit on one line on a phone.
- **Explicit `px` typography & responsive spacing.** All CSS Modules use explicit `px` font sizes, line heights, and spacing with mobile-first defaults and `@media (min-width: 640px)` / `768px` / `1024px` / `1280px` overrides at the bottom of each `.module.css` file.
- Check every change at `360px`: no horizontal scroll, body text at least `14px`, helper text at least `11px`.


## Refresh

There is no manual Refresh button on order pages (removed); data refreshes via navigation and `router.refresh()` after actions.


## Header, search and account menu

- The header search icon (all sizes) opens `<SearchDialog>` (`components/store/search-dialog.tsx`, server action `searchProducts` / `getSearchDiscovery` in `features/products/search-actions.ts` and 3-tier smart search `searchCatalogProducts` in `features/products/types.ts` supporting natural-language gift/recipient queries, Hinglish price ranges like `under 500 to 700`, synonyms, typo tolerance, price-relaxed matches, and similar-product fallbacks): zero-scroll discovery view (Recent Searches, Trending chips, and 2×2 `SearchMiniCard` grid) when empty, live results + fallback suggestions when typing, and Enter or "See all results" goes to `/products?q=`. Don't link the search icon to `/products`.
- `/account/profile` is a hub of links to server-rendered section routes (the list is for phones only: from 768px it is hidden and the tabs + Personal details open right on `/account/profile`, `ProfileSectionTabs`, built on the shared `PillTabs` in link mode, same as FAQ / legal) (`/account/profile/personal|password|privacy|deactivate`, `ProfileHub` / `ProfileSectionShell` in `components/account/profile-sections.tsx`); admin Settings / Account / Launch use `?section=` read on the server plus `useSectionNav` (`hooks/use-section-nav.ts`). "Your data & privacy" exports HTML / JSON / CSV. `/account/orders` has a period filter (`?period=30d|3m|6m|all|YYYY|YYYY-MM`, default last 3 months, `features/orders/customer-period.ts`) and instant client-side status tabs.
- **Checkout offers:** the promo row in Step 2 reads "Offers & promo codes · N offers" when the shop lists public codes and opens `PromoOffersDialog` (`components/store/promo-offers-dialog.tsx`: "Save more with coupons" bottom sheet on phones, 480px dialog from 640px; it is a normal `Dialog` docked to the bottom by its own CSS, so hardware Back still closes it). It holds the type-a-code field (Apply inside the field) and a collapsible "Available Coupons (N)" tray of ticket cards (dashed divider with side notches): headline, code, minimum, validity, then a bottom strip: "You save ₹X on this order" + Apply, or "Shop for ₹X more to unlock" + Add items (links to /products), or Applied + Remove; the best eligible saving is tagged. **State each saving once:** the applied-promo card in Step 2 shows only the code, its description and Remove / "Browse other offers" (no amount); the amount lives in `PriceBreakdown`'s "Promo discount" line, and its "You saved ₹X" banner only appears when delivery savings add to the promo (never repeat the same figure). Don't add "CODE applied · Saving ₹X" pills to the order summary. Admin promo cards have Edit and Extend (Extend is the primary action once a code has expired).
- Account pages are organised into tabs (`My orders` at `/account/orders`, `Profile`, and `Addresses` at `/account/profile`, plus a mobile-only `Settings` tab at `/account/profile?tab=settings` in `AccountNav`). On web (`sm+`), `ThemeToggle` sits directly in the storefront `Header` and admin `AdminTopbar`; on mobile (`< sm`), it is hidden from the top header and managed inside `AccountMenu`, `AdminAccountMenu`, and the mobile `Settings` tab (`ThemeSegmentedControl`). On mobile (`< sm`), pages that hide `MobileBottomNav` (Product Detail `/products/[slug]` and `/checkout`) show `MobileHeaderShortcuts` (Wishlist and Cart icons) directly in the top header. Admin order detail URLs use the human-readable `orderCode` (`/admin/orders/KK-4NAJZY` and `/admin/orders/KK-4NAJZY/invoice`), with `getOrderById` accepting both `order_code` and UUID.

- A paid payment can only be marked refunded once the order is shipped, delivered or cancelled (`REFUNDABLE_STATUSES` in payment-rules.ts, DB guard in migration 0043). Before dispatch (pending / confirmed / packed) the admin cancels the order first, then records the refund.


## Toasts after actions

In a `useTransition` flow that ends with `router.refresh()`, show the SUCCESS toast with `later(() => toast.success(...))` from `useToastAfter(pending)` (`hooks/use-toast-after.ts`) so it appears right after the loader ends, not while it still spins. Error toasts stay immediate.


- **Task pages use the compact page header.** Cart and Checkout render `<PageHeader compact />` (`components/store/page-header.tsx`): a small `h1` (24px phone / 28px desktop) with no breadcrumbs and no description, so the content starts higher. Content pages (FAQ, legal, category) keep the full banner. On phones Checkout hides the header entirely and uses its sticky app bar instead. When a payment/validation error needs a phone keyboard open, call `keepAboveKeyboard` (`checkout-form.tsx`) so the field is not hidden: `--kbInset` adds scroll room on `.checkoutFlowWrap`.

- **Global search dialog suggestions load as a skeleton.** "Trending & categories" and "Trending & recommended" come from `getSearchDiscovery()` (cached module-level after the first load). Until they arrive, `SearchDialog` renders the SAME sections with `placeholderSearchDiscovery()` inside `<Skeletonize>` (`DiscoveryGate`); if the request fails the sections are simply hidden (no endless skeleton).

## Server-side filters: one loader format (mandatory)

Any filter, period picker or tab that changes the URL and refetches on the server MUST use `useFilterNavigation(serverSignature)` (`src/hooks/use-filter-navigation.ts`): `navigate(url, optimistic?)` for buttons/dropdowns, `expect(signature)` for a `<Link>` click, `{ quiet: true }` for search-as-you-type. It blocks the page with the app-wide "Please wait" loader (`useBlockWhile`) and returns `loading`, which swaps the results for a `<Skeletonize>` placeholder. Used by customer My orders, admin Orders and the admin dashboard range. Never hand-roll `useTransition` + `router.push` for a filter.

## Admin orders toolbar: scope tabs + search + ONE Filters button (mandatory shape)

Never stack dropdowns or give every filter its own button. `OrdersBrowser` (`components/admin/order-filters.tsx`): row 1 = scope tabs (Needs action / All orders); row 2 = search + the single **Filters** button (on BOTH tabs). **All orders = ALL TIME by default.** The Filters popup (full-screen on phones) holds Period (quick chips + financial year + month), Status, Payment and Returns and applies with "Show results" (a real `<Link>`, plus `expect(signature)` so the loader waits for the server). What is applied shows as removable chips (period, status, payment, returns) with "Clear all". On **Needs action** the popup narrows the list by period/status/payment (kept on that tab); it also shows underline queue tabs (Everything / Payments to verify / To pack & ship / return stages, with counts). The list is `OrdersInfiniteList` (server page 1, then `loadMoreOrders` on scroll) and renders one ROW per order under a sticky column-name header on desktop (Order | Customer | Products | Status & Updated | Payment | Total | Placed; Payment and Placed fold into the status stack / order cell on narrower widths; phones show a stacked card). It is an ARIA `table` built from a CSS grid (`OrdersTable` in `orders-table.tsx`), so the column names must stay. **Columns are chosen by the width of the LIST (CSS container query `@container orders`: 5 columns from 640px, 7 from 960px), never by viewport media queries**, because the admin sidebar takes ~260px of a 1024px screen. Queue tabs are choices, not filters: no chip and no "Clear all" for them. In the status stack the badge, "Cancelled by …", payment and to-do tag sit one under the other.

**Order rows are visual:** product PHOTOS, never product names, in admin and on the customer My orders cards (`components/shared/order-item-thumbs.tsx`): ONE square photo box per order and everything is managed inside it (1 product = the photo, 2 = split in two, 3 = one big + two small, 4+ = 2×2 with "+N"); no caption text, the full list is the box label/tooltip. Status/payment badges in the list are compact (`compactBadge`), and the only "what to do" hint is a small tag like `Confirm order · 17h` (amber after 24h, red after 72h). Keep payment/status labels short (`paymentDisplay`: `Refund due`, `Payment sent` + detail).

## Tabs: one component, three looks (mandatory)

Every tab row in the app is `SegmentedTabs` (`components/shared/segmented-tabs.tsx`); never write a tab style in a page CSS file. Pick `variant` by purpose: **segmented** (default, a sunken track with a raised active key, for 2-4 options that switch a view: List/Tiles, Needs action/All orders, theme), **underline** (text row with an underline for sections or queues with counts: order status, kinds of work; scrolls sideways on phones), **pills** (separate rounded chips for filters/categories). All support counts, `attention`, icons, keyboard arrows/Home/End with `role="tablist"`, visible focus and 44px phone touch height. A new tab look = a new `variant` in that component, so every page can reuse it. Every pill row (categories, FAQ, legal, profile sections, product options) is `<SegmentedTabs variant="pills">`; `PillTabs` is internal to that file and must not be imported anywhere else. `tone="tint"` = quiet outlined chip, `href` on an item = a link chip (`role="navigation"`). The vertical section lists in Admin Settings / Account / Launch are section hubs (rich rows with meta), not tabs.
