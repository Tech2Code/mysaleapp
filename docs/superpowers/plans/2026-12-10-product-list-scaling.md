# Product List Scaling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin Products opens fast with any catalogue size (server-side page, search, filters, counts, infinite scroll), and no other page loads or ships the whole catalogue when it does not need to.

**Architecture:** Copy the proven admin Orders pattern: server renders page 1 from URL filters, a server action (`loadMoreAdminProducts`) returns later pages, a client `ProductsInfiniteList` appends them on scroll, filters go through `useFilterNavigation`. Filter-chip counts come from cheap `head` count queries. Separately, fix the audit findings: silent 1000-row cap on `getActiveProducts`, and the whole catalogue serialized into every store page (layout CartDrawer), cart, checkout and wishlist.

**Tech Stack:** Next.js 16 (Cache Components), Supabase/PostgREST, Zod, Vitest, plain CSS Modules (no Tailwind).

**Spec:** none written; requirements are the user's message of 2026-12-10 (admin products page unresponsive because all products load at once; fix UI/UX/API calls; audit the same problem elsewhere). Research notes are in "Audit findings" below.

## Audit findings (what the plan fixes, and what it deliberately leaves)

| # | Where | Problem | Decision |
|---|---|---|---|
| A1 | `listAllProducts` (`features/products/admin-queries.ts:17`) + `ProductsView` | `select *` with no limit; all rows rendered; filter/search in browser; PostgREST `max_rows = 1000` (`supabase/config.toml:18`) silently truncates | **Fix (Tasks 1-5)** |
| A2 | `getActiveProducts` (`features/products/queries.ts:29`) | same 1000-row silent cap on the storefront catalogue | **Fix (Task 6)** |
| A3 | `app/(store)/layout.tsx:17-33` | whole catalogue serialized into the RSC payload of EVERY store page, only to feed `CartDrawer` | **Fix (Task 7)** |
| A4 | `cart/page.tsx`, `checkout/page.tsx` (full `images[]`), `wishlist/page.tsx` | whole catalogue sent to the client; cart/wishlist only need the saved ids | **Fix (Task 7)** |
| A5 | `/products` and `/category/[slug]` (`ProductBrowser`) | all active items sent to the client, paginated 12 per page in the browser; smart search (typo tolerance, Hinglish, synonyms) needs the in-memory list | **Leave.** Cached, slim `toListItem` projection, fine to a few hundred products. Trigger to revisit: more than ~500 active products. Documented in `docs/ui-patterns.md` (Task 8) |
| A6 | `listPromoCodes` (`features/settings/queries.ts:160`) | no limit | **Fix (Task 6)**: `.limit(500)`, promo codes are few |
| A7 | already bounded: customer orders (`limit 100`), reviews (`200`), stock alerts (`200`), admin orders (page 20), admin search (`limit 4-5`), `listAllCategories` (categories are few) | none | Leave |

## Global Constraints

- Plain CSS Modules only, `camelCase` classes, one compact rule per line, `px` units, `@media` at the bottom, theme variables only (CLAUDE.md "CSS Architecture").
- Shared inputs only: `SearchField`, `SelectField` from `@/components/form`; tabs only `SegmentedTabs` (`docs/ui-patterns.md`).
- Server-side filters MUST use `useFilterNavigation(serverSignature)`; skeleton = real view in `<Skeletonize>` with data from `features/products/placeholders.ts`; every Server Action validates with Zod and calls `assertAdmin()` first.
- Money/limits/patterns from `@/lib/validation` (`LIMITS`, `v`); no inline numbers in schemas.
- Do not edit applied migrations; this plan needs NO migration (columns/indexes unchanged). Products are few; no trigram index (revisit with A5).
- Admin list page size = `24` (`ADMIN_PRODUCTS_PAGE_SIZE`). Stock-chip definitions are unchanged: low stock = `stock > 0 && stock <= 5`, sold out = `stock = 0`.
- Pre-commit gate (user rule): `npm run build`, `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npm run test` all clean; browser-verify at 360px and desktop. Commit only when the user asks.

## Review Focus

- A page number past the last page (a filter shrank the list): show page 1 instead of crashing (PostgREST `PGRST103`), same as orders.
- A product created/deleted while scrolling shifts pages: never show one row twice, never loop on an empty page.
- Search text containing `% , ( ) " ' \` or only symbols: must not alter the PostgREST filter; symbols-only returns an empty list, not everything.
- Toggling Active/Featured on a row while a filter such as "Active" is applied: row must not vanish mid-click or break counts (counts refresh via `router.refresh()`).
- Catalogue larger than 1000 rows: `getActiveProducts` returns all of them, not the first 1000.
- A cart containing a product that was deleted/hidden: cart shows it unavailable (not a crash, not silently dropped without notice).

---

## File Structure

- Create `src/features/products/admin-filters.ts`: pure filter parsing/normalisation + signature (client-safe, no `server-only`).
- Create `src/features/products/admin-filters.test.ts`.
- Modify `src/features/products/admin-queries.ts`: replace `listAllProducts` with `listAdminProducts`, add `getAdminProductCounts`.
- Modify `src/features/products/types.ts`: add `AdminProductRow` slim type + `ADMIN_PRODUCT_SELECT`.
- Modify `src/features/products/actions.ts`: add `loadMoreAdminProducts`.
- Create `src/components/admin/products-infinite-list.tsx` (+ extend `admin-views.module.css` with `.listFooter*` classes).
- Modify `src/components/admin/products-view.tsx`: server-driven filters, counts, category select, infinite list; keep stock alerts and view toggle.
- Modify `src/app/admin/(panel)/products/(list)/page.tsx` and `loading.tsx`; `src/features/products/placeholders.ts`.
- Create `src/lib/paginate-all.ts` + test (fetch-all-pages helper for the 1000 cap).
- Modify `src/features/products/queries.ts` (A2), `src/features/settings/queries.ts` (A6).
- Create `src/features/products/live-actions.ts` (`getLiveProducts`) + `src/hooks/use-live-products.ts`; modify `app/(store)/layout.tsx`, cart/checkout/wishlist pages and their views.
- Docs: `docs/ui-patterns.md`, `docs/admin.md`, `CLAUDE.md` (test counts), `DEVELOPMENT_LOG.md`.

---

### Task 1: Admin product filters (pure module)

**Files:**
- Create: `src/features/products/admin-filters.ts`
- Test: `src/features/products/admin-filters.test.ts`

**Interfaces:**
- Produces:
  - `export const ADMIN_PRODUCTS_PAGE_SIZE = 24`
  - `export const PRODUCT_STOCK_FILTERS = ["all","active","hidden","featured","low-stock","sold-out"] as const`; `export type ProductStockFilter = (typeof PRODUCT_STOCK_FILTERS)[number]`
  - `export type AdminProductFilters = { filter: ProductStockFilter; category: string | null; q: string }` (`category` = category id uuid)
  - `export function parseAdminProductFilters(sp: Record<string, string | string[] | undefined>): AdminProductFilters`
  - `export function sanitizeProductSearch(raw: string): string` (strips PostgREST-significant chars, collapses spaces, max `LIMITS.productSearch.max`)
  - `export function productFiltersSignature(f: AdminProductFilters): string` (`"filter|category|q"`)
  - `export function productFiltersToSearchParams(f: AdminProductFilters): URLSearchParams` (omits defaults: `all`, null, empty)

- [ ] **Step 1: Write the failing tests** (`admin-filters.test.ts`):
  - `parseAdminProductFilters({})` → `{ filter: "all", category: null, q: "" }`
  - unknown `filter=hack` → `"all"`; `category=not-a-uuid` → `null`; valid uuid kept; array values use the first
  - `sanitizeProductSearch('red, saree (%"x\\)')` → no `,()%"\` and no double spaces; `"%%%"` → `""`; 200-char input is cut to `LIMITS.productSearch.max`
  - `productFiltersToSearchParams` of defaults has `size === 0`; with `{filter:"sold-out", q:"diya"}` → `filter=sold-out&q=diya`
  - signature differs when any field differs, equal for equal filters
- [ ] **Step 2: Run** `npx --no-install vitest run src/features/products/admin-filters.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module. Add `productSearch: { max: 64 }` to `LIMITS` in `src/lib/validation/` (check how `orderSearch` is declared and mirror it). Validate uuid with `z.uuid().safeParse`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit** (only if the user has asked for commits): `feat(products): admin product filter parsing`.

### Task 2: Paged admin query + counts

**Files:**
- Modify: `src/features/products/types.ts` (add near `PRODUCT_SELECT`)
- Modify: `src/features/products/admin-queries.ts` (remove `listAllProducts`)

**Interfaces:**
- Consumes: Task 1 exports.
- Produces:
  - `export const ADMIN_PRODUCT_SELECT = "id, name, slug, price, stock, images, is_active, is_featured, created_at, category:categories(name, slug)"`
  - `export type AdminProductRow = { id: string; name: string; slug: string; price: number; stock: number; image: string | null; isActive: boolean; isFeatured: boolean; categoryName: string | null }` (only the FIRST image is kept)
  - `export async function listAdminProducts(filters: AdminProductFilters, page: number): Promise<{ products: AdminProductRow[]; total: number; page: number }>`
  - `export type AdminProductCounts = Record<ProductStockFilter, number>`; `export async function getAdminProductCounts(category: string | null): Promise<AdminProductCounts>` (six parallel `select("id",{count:"exact",head:true})` queries, each narrowed by `category` when set, so chips show counts for the chosen category)
  - `export async function listProductCategoryOptions(): Promise<{ id: string; name: string }[]>` (`categories` select `id, name` ordered by `sort`)

- [ ] **Step 1: Implement** `listAdminProducts`: `requireAdmin()` in parallel with the query (as the current function does); `.select(ADMIN_PRODUCT_SELECT, { count: "exact" })`, `.order("created_at", {ascending:false}).order("id")` (tiebreak keeps pages stable), `.range(from, from + SIZE - 1)`; apply the filter chip (`active`→`eq is_active true`, `hidden`→false, `featured`→`eq is_featured true`, `low-stock`→`gt stock 0` + `lte stock 5`, `sold-out`→`eq stock 0`), `category` → `eq category_id`, `q` → for each `searchTokens(q)` token `.or(tokenOrFilter(token, ["name","slug"]))` (same as `search-actions.ts`); if `q` was non-empty but sanitised to `""`, return an empty result; on `error.code === "PGRST103" && page > 1` retry page 1 (as `listOrders`).
- [ ] **Step 2: Implement** `getAdminProductCounts` and `listProductCategoryOptions`.
- [ ] **Step 3: Verify** `npx --no-install tsc --noEmit --incremental false` shows errors ONLY in `products/(list)/page.tsx` and `products-view.tsx` (they still import `listAllProducts`/old props; fixed in Tasks 4-5). Grep that nothing else imports `listAllProducts`: `Grep "listAllProducts" src` → only those two.
- [ ] **Step 4: Commit** `feat(products): paged admin product query with counts`.

### Task 3: `loadMoreAdminProducts` server action

**Files:**
- Modify: `src/features/products/actions.ts`
- Test: `src/features/products/admin-filters.test.ts` (schema part) or a new `load-more-schema.test.ts` if the schema is exported

**Interfaces:**
- Consumes: `listAdminProducts`, `parseAdminProductFilters`, `ADMIN_PRODUCTS_PAGE_SIZE`.
- Produces: `export async function loadMoreAdminProducts(input: { filter: string; category: string | null; q: string; page: number }): Promise<ActionResult<{ products: AdminProductRow[]; total: number }>>`

- [ ] **Step 1: Write failing test** for the exported Zod schema `loadMoreAdminProductsSchema`: rejects `page` 1 and 1001, non-integer, `q` longer than `LIMITS.productSearch.max`, bad `filter`; accepts a valid input.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** mirroring `loadMoreOrders` (`features/orders/admin-actions.ts:821-845`): `assertAdmin()` first, `safeParse`, call `listAdminProducts`, `fail("Could not load more products. Please try again.")` on throw. Re-run filters through `parseAdminProductFilters` so the server never trusts the client's strings.
- [ ] **Step 4: Run** test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(products): load-more action for the admin product list`.

### Task 4: `ProductsInfiniteList` component

**Files:**
- Create: `src/components/admin/products-infinite-list.tsx`
- Modify: `src/components/admin/admin-views.module.css` (add `.listFooter`, `.listFooterText`, `.listFooterError`, `.listSentinel`, `.listSpinner` next to the existing product classes, copying `admin-orders.module.css` rules)

**Interfaces:**
- Consumes: `loadMoreAdminProducts`, `AdminProductRow`, `ADMIN_PRODUCTS_PAGE_SIZE`.
- Produces: `export function ProductsInfiniteList({ initialProducts, total, filters, viewMode, waitingByProduct }: { initialProducts: AdminProductRow[]; total: number; filters: AdminProductFilters; viewMode: "tiles" | "table"; waitingByProduct: Map<string, number> })`. The parent gives it a `key` equal to `productFiltersSignature(filters)` so a new filter restarts at page 1 (same contract as `OrdersInfiniteList`).

- [ ] **Step 1: Move the tile grid and the table markup** out of `products-view.tsx` into this component unchanged (same classes, `ProductFlagSwitch`, `ProductRowActions`, `ProductImage`), reading `AdminProductRow` fields (`image` instead of `images[0]`, `categoryName` instead of `category?.name`).
- [ ] **Step 2: Add paging** copied from `orders-infinite-list.tsx`: state `products/totalCount/nextPage/loading/error`, `busyRef`, de-dupe by id, stop on an empty page (`setTotalCount(products.length)`), `IntersectionObserver` sentinel with `rootMargin: "480px 0px"`, footer with "Showing N of M. Scroll for more.", "Load more" button, error + "Try again", end message. `aria-live="polite"` on the footer.
- [ ] **Step 3: Row state after props change:** when `initialProducts` identity changes (after `router.refresh()` from a toggle), reset local state from props using the "compare previous prop" pattern already used for `stockAlerts` in `products-view.tsx:45-50` (not an effect).
- [ ] **Step 4: Verify** `tsc` clean for this file; visual check happens in Task 5.
- [ ] **Step 5: Commit** `feat(admin): infinite product list component`.

### Task 5: Wire the page, view, filters, skeleton

**Files:**
- Modify: `src/app/admin/(panel)/products/(list)/page.tsx`, `loading.tsx`
- Modify: `src/components/admin/products-view.tsx`
- Modify: `src/features/products/placeholders.ts`
- Test: `src/app/loading-contract.test.ts` must still pass (existing)

**Interfaces:**
- Consumes: Tasks 1-4.
- Produces: `ProductsView` props `{ products: AdminProductRow[]; total: number; counts: AdminProductCounts; categories: {id:string;name:string}[]; filters: AdminProductFilters; stockAlerts?: StockAlert[]; shopName?: string }`; `placeholderAdminProducts(n = 12): AdminProductRow[]`, `placeholderAdminProductCounts(): AdminProductCounts`.

- [ ] **Step 1: Page** `async function AdminProductsPage({ searchParams }: PageProps<"/admin/products">)`: `await searchParams`, `parseAdminProductFilters`, then `Promise.all([listAdminProducts(filters, 1), getAdminProductCounts(filters.category), listProductCategoryOptions(), listStockAlerts(), getStoreSettings()])`. Page is always page 1; later pages come from the action (no `?page=`).
- [ ] **Step 2: View:** delete the client-side `filteredProducts`/`filterChips` memo and the `search`/`filter` state. Use `useFilterNavigation(productFiltersSignature(filters))`; chips = `SegmentedTabs variant="pills"` with `counts[chip]`, `onChange` → `navigate(url, optimistic)`; category = `SelectField` (`fieldSize="md"`, options "All categories" + categories; changing it navigates and keeps `filter`/`q`); search = `SearchField` with the 350 ms debounce, minimum 2 characters or empty, `{ quiet: true }` (copy the debounce + `sentQueries` logic from `order-filters.tsx:57-137` rather than re-inventing it). URL is built with `productFiltersToSearchParams` → `/admin/products?...`. Header description uses `counts.all` and `counts.active`. While `loading`, render `<Skeletonize><ProductsInfiniteList … placeholders/></Skeletonize>`. Empty states: "No products yet" only when `counts.all === 0` and no filters; otherwise "No products match" with a "Show all products" button that navigates to the bare URL. Keep the stock-alert card, view toggle and Import CSV dialog untouched.
- [ ] **Step 3: Placeholders + loading.tsx:** `loading.tsx` renders `<ProductsView products={placeholderAdminProducts(12)} total={12} counts={placeholderAdminProductCounts()} categories={[]} filters={DEFAULT} />` inside `<Skeletonize>`.
- [ ] **Step 4: Verify gates:** `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npx --no-install vitest run src/app/loading-contract.test.ts`, then `npm run build` (loading.tsx changed, per `docs/ui-patterns.md`).
- [ ] **Step 5: Browser check** (Playwright in scratchpad, user's `next dev` on 3000; ask the user for admin login, never store it): open `/admin/products` and confirm the first network response contains only 24 rows; scroll to load the next page; apply each chip, the category select and a search (`red`, `%%%`, `a,b)`) and confirm counts, no duplicates, no page freeze; toggle Active on a row under the "Active" chip; check list and tile views at 360px and 1280px, dark mode.
- [ ] **Step 6: Commit** `feat(admin): paged, server-filtered products page`.

### Task 6: Storefront data guards (A2, A6)

**Files:**
- Create: `src/lib/paginate-all.ts`, `src/lib/paginate-all.test.ts`
- Modify: `src/features/products/queries.ts:29-48`, `src/features/settings/queries.ts:160-170`

**Interfaces:**
- Produces: `export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, pageSize = 1000): Promise<T[]>` (loops `range(from, from+pageSize-1)` until a page returns fewer than `pageSize` rows; throws `new Error(error.message)` on error; hard cap 50 pages as a runaway guard).

- [ ] **Step 1: Write failing tests:** 2,500 fake rows served in pages of 1000 → returns all 2,500 in order; exactly 1000 rows → makes a second call that returns `[]` and stops; error on page 2 → throws; empty first page → `[]`.
- [ ] **Step 2: Run** `npx --no-install vitest run src/lib/paginate-all.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `fetchAllPages`.
- [ ] **Step 4: Run** test. Expected: PASS.
- [ ] **Step 5: Use it in `getActiveProducts`:** `fetchAllPages((from, to) => supabase.from("products").select(PRODUCT_SELECT).eq("is_active", true).order("created_at", {ascending:false}).order("id").range(from, to).returns<ProductRow[]>())`, keeping `"use cache"`, `cacheLife`, `cacheTag` and the error message unchanged. Add `.limit(500)` to `listPromoCodes`.
- [ ] **Step 6: Run** `npm run test` (existing suites touching products/search must stay green).
- [ ] **Step 7: Commit** `fix(products): load the whole catalogue past the 1000-row API cap`.

### Task 7: Stop shipping the whole catalogue to cart/layout/checkout/wishlist (A3, A4)

**Files:**
- Create: `src/features/products/live-actions.ts` (public server action), `src/hooks/use-live-products.ts`
- Modify: `src/app/(store)/layout.tsx`, `cart/page.tsx`, `checkout/page.tsx`, `wishlist/page.tsx`, `src/components/store/cart-drawer.tsx`, `cart-view.tsx`, `checkout-form.tsx`, `page-views.tsx`, wishlist view
- Test: `src/features/products/live-actions.test.ts`

**Interfaces:**
- Produces:
  - `export async function getLiveProducts(ids: unknown): Promise<ActionResult<{ live: LiveProduct[]; cards: ProductCardData[] }>>`: Zod `z.array(z.uuid()).max(50)`, de-dupes, reads from the cached `getActiveProducts()` (no new DB query), returns only the requested active products; `LiveProduct` as in `components/store/live-cart.ts` with `images` = first photo only. Rate-limit is not needed (cached memory read, no PII).
  - `export function useLiveProducts(ids: string[]): { products: LiveProduct[]; cards: ProductCardData[]; ready: boolean }` (client hook: calls the action when the id set changes, keeps the previous result while reloading, `ready` false until the first answer; cart-page empty-cart suggestions come from a separate small server prop `picks: LiveProduct[]` of 4 in-stock items).
- Consumes: `useCart` item ids (`@/store/cart`), `useWishlist` ids.

- [ ] **Step 1: Write failing tests** for `getLiveProducts` (mock `getActiveProducts`): unknown ids omitted; inactive/deleted product omitted; > 50 ids rejected; non-uuid rejected; duplicate ids returned once; `images` has at most one entry in `live`.
- [ ] **Step 2: Run** the test. Expected: FAIL.
- [ ] **Step 3: Implement** the action and hook. `useLiveCart(products)` stays as is; its callers now pass `useLiveProducts(cartIds).products`. A cart line whose product is missing from the answer is already treated as unavailable by `resolveLiveLine` (`live-cart.ts`), which covers the deleted-product Review Focus item; add a test line in `live-cart` tests if a suite exists, else assert it in `live-actions.test.ts`.
- [ ] **Step 4: Swap consumers:** layout drops `getActiveProducts` + the `liveProducts` map and renders `<CartDrawer />` (hook inside); cart page passes `picks` only; checkout page keeps profile/addresses and passes no catalogue (hook inside `CheckoutForm`; it must show its existing skeleton until `ready`, and must not allow placing an order before `ready`; the server still re-prices at order time); wishlist page passes nothing and the view uses `cards` from the hook.
- [ ] **Step 5: Run** tsc, lint, `npm run test`, `npm run build`.
- [ ] **Step 6: Browser check (mandatory, this touches money flows):** empty cart; add product from list, open drawer, price/stock correct; change quantity; cart page; checkout through to the review step with a variant product; hide a product in admin then reload cart (shows unavailable); wishlist add/remove while signed out and in; confirm the view-source / RSC payload of `/` no longer contains the catalogue; 360px and desktop.
- [ ] **Step 7: Commit** `perf(store): stop serializing the whole catalogue into every page`.

### Task 8: Docs and final gate

**Files:** `docs/ui-patterns.md`, `docs/admin.md`, `CLAUDE.md`, `README.md` (only where counts/conventions change), `DEVELOPMENT_LOG.md` (append entry: timestamp IST, request, root cause, fix, files).

- [ ] **Step 1:** `docs/ui-patterns.md`: add "Admin products list" section (server-side filters, `ProductsInfiniteList`, page size 24, counts, skeleton) and a rule "Never `select` an unbounded list for an admin page: page it with `.range()` + `count`, or cap with `.limit()`; PostgREST truncates at 1000 rows". Document A5 (storefront `ProductBrowser` keeps in-memory list, revisit above ~500 products) and the new `getLiveProducts` cart/wishlist data path.
- [ ] **Step 2:** `CLAUDE.md`: update the test file/test count line from the real `npm run test` output; mention `listAdminProducts`/`fetchAllPages` where the data rules live.
- [ ] **Step 3: Full gate:** `npm run build`, `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npm run test`, all zero errors/warnings; diff review for unused exports (`listAllProducts` gone, `Product`-typed admin props gone) and debug code.
- [ ] **Step 4:** Report results to the user; commit/push only if they ask.

---

## Self-Review

- **Coverage:** user's asks → admin pagination/filter/category/on-screen scroll + fewer API calls (Tasks 1-5); "deep audit elsewhere" → Audit table, fixes A2/A3/A4/A6 (Tasks 6-7), A5 consciously deferred with a trigger, documented (Task 8).
- **Types:** `AdminProductFilters`, `AdminProductRow`, `AdminProductCounts`, `ProductStockFilter`, `ADMIN_PRODUCTS_PAGE_SIZE`, `loadMoreAdminProducts`, `getLiveProducts`, `useLiveProducts` are named identically wherever used.
- **Proportion/risk:** Tasks 1-5 are one shippable unit (the reported bug). Tasks 6-8 are independent and can stop there if the user wants only the admin fix. Task 7 is the riskiest (cart/checkout), hence the mandatory browser check.
- **Known limits:** no DB index on `products.name/slug` (small table); admin search matches name and slug only (category is filtered with the select, not by text).
