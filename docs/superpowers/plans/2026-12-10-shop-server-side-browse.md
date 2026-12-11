# Shop browse on the server (/products + /category) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/products` and `/category/[slug]` stop serializing the whole catalogue into the page: the server searches, sorts and pages, and sends only the 12 cards on screen.

**Architecture:** The existing scoring (`parseSearchQuery` / `scoreProductSearch`: synonyms, typos, Hinglish price phrases) stays in TypeScript, but moves into one pure function that runs on the server over the cached catalogue (`getActiveProducts`, already in memory, 588 rows scored in milliseconds). The URL is the state (`?q=&category=&sort=&page=`); page 1 of a run is rendered by the server page, later pages come from a public Server Action appended by an infinite list: the same shape as the admin Products list (`useFilterNavigation`, `revalidate`-free, `Skeletonize`).

**Tech Stack:** Next.js 16 (Cache Components), Server Actions + Zod, Vitest, plain CSS Modules, Playwright (scratchpad) for browser checks.

**Spec:** none written. The requirements are the six points agreed in chat, mapped below. Current behaviour to preserve is in `src/components/store/product-browser.tsx` (read it first).

## The six points and how each is applied

| # | Point | Applied as |
|---|---|---|
| 1 | URL is the state | `?q=&category=&sort=&page=` parsed on the server (Task 1, 3) |
| 2 | Search in the DB | **Ruling:** not SQL. Scoring (stems, typos, "under 500", "500 ke andar", gender intent) cannot be reproduced in Postgres FTS without losing results, and the header search already runs it in TypeScript. It runs server-side in memory over the cached catalogue (Task 1, 2). `shortcut:` fine up to ~5000 products; past that move candidate selection to `pg_trgm`/FTS and keep the scorer for ranking. |
| 3 | Sort indexes | **Ruling:** no per-request DB query exists any more (the catalogue is read once per revalidate through `fetchAllPages`, ordered by `created_at desc, id`, index `products_created_idx` already exists), so a price index would be unused. Not added. |
| 4 | Cache | Query-less pages (browse by category/sort/page) are `use cache` + `CACHE_TAGS.products`; typed searches are computed per request from the cached catalogue, never cached per query string (unbounded keys) (Task 2). Public action rate limited (migration 0099). |
| 5 | UX | Debounced search (350ms), skeleton while loading, scroll-to-results on filter change, infinite scroll + page buttons as today (Task 3) |
| 6 | SEO | Canonical per page, `noindex` for `?q=` and non-default `?sort=`, `pagination` prev/next, ItemList JSON-LD lists the page's items only (Task 5) |

## Global Constraints

- Plain CSS Modules, camelCase, one rule per line, `px` only, no Tailwind, no inline styles (CLAUDE.md).
- Every Server Action validates with Zod; limits come from `LIMITS.*` (`LIMITS.search.max`); public actions call `limited(scope)` BEFORE doing work.
- Never ship `searchText`, descriptions, specs or SEO fields to the browser; card payload = `toCardData` with first photo only.
- Hidden/inactive products never appear (source is `getActiveProducts`).
- Page size stays `PRODUCTS_PER_PAGE = 12`; `?page=N` renders N as the first page of the visible run, scrolling appends N+1…
- Migrations are applied by Claude with the Supabase CLI (`db push --remote --dry-run`, then `--yes`, separate commands). Never edit an applied file.
- Run `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npm run test`, `npm run build` before commit. `npm run build` can break the user's running `next dev`: say so.
- Do not touch files outside this plan's list without saying why (other people's WIP shares the tree).

## Review Focus

- `?page=` past the last page (e.g. `?page=99`): clamp to the last page, never an empty grid or a 500.
- `?q=` hostile or long (`%`, `,`, `(`, emoji, 500 chars): trimmed to `LIMITS.search.max`, never throws.
- Zero-match search ("under 50" with nothing that cheap): shows the same "popular picks" fallback as today, not an empty page.
- Sold-out products sort after in-stock ones in every sort (current behaviour).
- Catalogue changes while scrolling: an appended page must never repeat a card already shown.
- Back/forward and a shared URL reproduce the same results and the same scroll-run (`?page=3` shows page 3 first).
- Header search dialog (`searchProducts`) and cart/wishlist are untouched and still work.
- `/products` page HTML no longer contains `searchText` or other products' descriptions.

---

### Task 1: Pure shop query module

**Files:**
- Create: `src/features/products/shop-query.ts`, `src/features/products/shop-query.test.ts`
- Modify: `src/features/products/types.ts` (only if `ProductListItem`/`toListItem` become unused: leave removal to Task 6)

**Interfaces:**
- Produces:
  - `PRODUCTS_PER_PAGE = 12`, `SHOP_SORTS` (`featured | new | price-asc | price-desc`, with labels), `type ShopSort`.
  - `type ShopFilters = { q: string; category: string; sort: ShopSort; page: number }`; `DEFAULT_SHOP_FILTERS`.
  - `parseShopFilters(raw: Record<string, string | string[] | undefined>): ShopFilters` (trims and caps `q` to `LIMITS.search.max`, unknown sort → `featured`, category = slug or `"all"`, page ≥ 1 integer).
  - `shopFiltersToSearchParams(f: ShopFilters): URLSearchParams` (omits defaults) and `shopFiltersSignature(f): string`.
  - `runShopQuery(products: Product[], f: ShopFilters): ShopPageResult` where `ShopPageResult = { cards: ProductCardData[]; total: number; totalPages: number; page: number; fallback: boolean }`. `page` is clamped into `1..totalPages`; `fallback` is true when nothing matched and `cards` are the 12 popular picks.

- [ ] **Step 1: Write failing tests** in `shop-query.test.ts` using `placeholderProduct(n)` overrides: (a) `parseShopFilters` defaults and clamps (`page=0`, `page=abc`, `sort=evil`, 500-char `q`); (b) category filter by slug; (c) each sort orders in-stock before sold-out then by price/created; (d) query "under 500" excludes dearer products; (e) page 2 returns items 13-24 and `totalPages` is right; (f) `page=99` returns the last page with `page` clamped; (g) no match → `fallback: true`, 12 cards, in-stock first; (h) cards carry no `searchText`/`description` keys and at most one image.
- [ ] **Step 2: Run** `npx vitest run src/features/products/shop-query.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module by MOVING the logic of `ProductBrowserBody`'s `visible` memo and its no-match fallback block (scoring via `parseSearchQuery`, `scoreProductSearch`, `priceDistanceToQuery`, `buildSearchText` on the full `Product`) into `runShopQuery`; output through `toCardData` + `images.slice(0, 1)`. Keep sort comparators byte-for-byte equivalent.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shop): pure server-side shop query (search, sort, page)`.

### Task 2: Server data layer + public action + rate limit

**Files:**
- Create: `src/features/products/shop-actions.ts` ("use server"), `src/features/products/shop-actions.test.ts`, `supabase/migrations/0099_shop_browse_rate_limit.sql`
- Modify: `src/features/products/queries.ts` (add cached reader), `src/features/products/schema.ts` (Zod schema)

**Interfaces:**
- Consumes: Task 1 exports; `getActiveProducts()`; `limited`, `RATE_LIMIT_MESSAGE` from `@/features/security/rate-limit`; `fail`, `ActionResult`.
- Produces:
  - `getShopPage(f: ShopFilters): Promise<ShopPageResult>` in `queries.ts` (server-only): when `f.q` is empty calls an inner `"use cache"` function keyed by `(category, sort, page)` with `cacheLife({ stale: 300, revalidate: 300, expire: 86400 })` and `cacheTag(CACHE_TAGS.products)`; when `f.q` is set computes directly from `getActiveProducts()` (no per-query cache entries).
  - `loadMoreShopProducts(input: unknown): Promise<ActionResult<{ cards: ProductCardData[]; total: number; totalPages: number }>>`: Zod `{ q, category, sort, page: int 2..500 }`, then `limited("shop-browse")`, then `getShopPage`.
  - Migration 0099 = latest `check_rate_limit` body (copy from `0098_live_products_rate_limit.sql`) plus scope `('shop-browse', 300, 600)`.

- [ ] **Step 1: Write failing tests** in `shop-actions.test.ts` (mock `./queries`' `getActiveProducts` and `@/features/security/rate-limit` like `live-actions.test.ts`): rejects bad input (page 1, page 501, sort "x"); returns `{ok:false}` and does not read the catalogue when `limited` is true; returns page 2 cards for a valid call; never returns a card key `searchText`.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** `shop-actions.ts`, the cached reader and the schema. Write the migration, read it, run `npx --no-install supabase db push --remote --dry-run`, read the output, then `npx --no-install supabase db push --remote --yes` (separate commands). Expected: only `0099_shop_browse_rate_limit.sql` listed and applied.
- [ ] **Step 4: Run** `npm run test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(shop): server-paged shop query action with rate limit (migration 0099)`.

### Task 3: /products page and browser UI (URL-driven)

**Files:**
- Create: `src/components/store/shop-browser.tsx`, `src/components/store/shop-results.tsx`
- Modify: `src/app/(store)/products/(list)/page.tsx`, `src/app/(store)/products/(list)/loading.tsx`, `src/components/store/page-views.tsx` (`ProductsPageView`), `src/components/store/product-browser.module.css` (reuse existing classes; add only what is missing), `src/features/products/placeholders.ts` (card placeholders instead of list items)

**Interfaces:**
- Consumes: Task 1/2 exports; `useFilterNavigation`, `useLoadMoreSentinel`, `Pagination`, `SearchField`, `SelectField`, `SegmentedTabs`, `Skeletonize`, `ProductCard`.
- Produces:
  - `ShopResults({ initial: ProductCardData[]; total: number; totalPages: number; page: number; filters: ShopFilters; fallback: boolean })`: renders the grid, appends further pages through `loadMoreShopProducts` when the sentinel nears (de-dupe by id, stop on an empty page, "Load more" + "Try again" fallbacks, remount on filter signature change), `Pagination` whose `onPageChange` navigates to `?page=N` (keeps other params), results count `aria-live="polite"`, the zero-match banner with "Clear filters".
  - `ShopBrowser({ categories, filters, result, preview? })`: sticky filter bar (search, sort ×2 as today, category pills) using `useFilterNavigation(signature)`; search is debounced 350ms and sanitised to `LIMITS.search.max`, `quiet: true`; filter/sort/category changes `navigate()` with `page` reset; scroll-to-results after a filter change as the current component does (`gap` logic) but without the client scoring; a `sentQueries`-style guard so typed text never loops against the server's trimmed `q`.
  - `/products/(list)/page.tsx`: `searchParams` is read inside a `<Suspense>` with the existing skeleton as fallback (Cache Components); calls `parseShopFilters` + `getShopPage` + `getCategoriesWithCounts`.

- [ ] **Step 1: Write the browser check first** (scratchpad Playwright, `m-shop.cjs`): at 1280px and 360px, `/products` idle shows 12 cards; `?q=candle` shows only matching cards and a count; `?page=3` shows page 3 first; scrolling to the bottom appends page 4; changing sort updates URL and list; `?q=zzzzqq` shows the fallback banner; no horizontal overflow; no console errors; HTML of `/products` contains no `searchText`. Run it now. Expected: FAIL on the `searchText` check and on `?page=3`-first (client browser).
- [ ] **Step 2: Implement** `ShopResults`, `ShopBrowser`, the page and skeleton as described, porting markup/classes from `ProductBrowserBody` (same CSS classes: `stickyFilterBar`, `controlsRow`, `browserGrid`, `resultsHeaderRow`, `noMatchBanner`…). Keep `priority` on the first 4 cards.
- [ ] **Step 3: Run** tsc, lint, `npm run test`. Expected: clean.
- [ ] **Step 4: Run the browser check** from Step 1 on the dev server (ask the user to restart `next dev` if it serves stale modules). Expected: all PASS, 12 cards idle, no console errors, header search dialog and add-to-cart still work.
- [ ] **Step 5: Commit** `feat(shop): /products searches, sorts and pages on the server`.

### Task 4: /category/[slug] on the same engine

**Files:**
- Modify: `src/app/(store)/category/[slug]/page.tsx`, `src/components/store/category-view.tsx`, `src/features/products/queries.ts` (`getProductsByCategory` only if now unused → leave for Task 6)

**Interfaces:**
- Consumes: `ShopResults`, `parseShopFilters`, `getShopPage`, `getCategoryBySlug`.
- Produces: `CategoryView({ category, result, filters })`: category locked (no filter bar, default sort), same `ShopResults` list with `?page=`.

- [ ] **Step 1: Extend the browser check** (`m-shop.cjs`): a category with more than 12 products idles at 12 cards, `?page=2` shows page 2 first, scrolling appends, `/category/<unknown>` is still a 404. Run. Expected: FAIL (all products shipped).
- [ ] **Step 2: Implement** the page (page body inside the existing `<Suspense>`; `searchParams` read there) and view; skeleton fallback unchanged.
- [ ] **Step 3: Run** tsc, lint, tests, the browser check. Expected: PASS.
- [ ] **Step 4: Commit** `feat(shop): category pages use the server-paged list`.

### Task 5: SEO for the paged shop

**Files:**
- Create: `src/features/products/shop-seo.ts`, `src/features/products/shop-seo.test.ts`
- Modify: both page files' `generateMetadata` and JSON-LD calls

**Interfaces:**
- Produces: `shopMetadataParts(basePath: string, f: ShopFilters, totalPages: number): { canonicalPath: string; noindex: boolean; prevPath: string | null; nextPath: string | null }`. Rules: canonical keeps only `page` (and `category` on `/products`), drops `q` and `sort`; `noindex` when `q` is set or `sort` is not the default; `prev`/`next` only when they exist (page 2's prev is the bare path).

- [ ] **Step 1: Write failing tests** for `shopMetadataParts`: default → canonical `/products`, indexable, next `?page=2`; `?page=2` → prev `/products`, next `?page=3`; `?q=x` → noindex, canonical `/products`; `?sort=price-asc` → noindex; last page → no next.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** it; wire `generateMetadata({ searchParams })` (alternates.canonical via `pageMetadata`, `robots`, `pagination`) and make `itemListJsonLd` receive the current page's cards. Check the rendered `<head>` with curl on `/products`, `/products?page=2`, `/products?q=x`.
- [ ] **Step 4: Run** tsc, lint, tests. Expected: clean.
- [ ] **Step 5: Commit** `feat(seo): canonical, noindex and prev/next for the paged shop`.

### Task 6: Remove the old client path, docs, gate

**Files:**
- Delete (after `grep` shows no importers): `src/components/store/product-browser.tsx` client scoring body, `src/components/store/paged-product-grid.tsx` (+ its CSS module if unused), `ProductListItem`, `toListItem`, `getProductListItems`, `placeholderListItems` if unused. `PRODUCTS_PER_PAGE` now comes from `shop-query.ts`.
- Modify: `docs/ui-patterns.md` (replace the "`/products` and `/category` still send…" bullet with the server-browse description and the in-memory scaling limit), `CLAUDE.md` (lists rule + migration 0099 + test counts), `README.md` (migration range, test counts), `docs/admin.md` only if mentioned, `DEVELOPMENT_LOG.md`.

- [ ] **Step 1: Delete dead code** found by `grep` (callers first, then removals); run tsc to prove nothing else imported it.
- [ ] **Step 2: Docs sync** as listed; counts from the real `npm run test` output.
- [ ] **Step 3: Full gate:** `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npm run test`, then `npm run build` (exit 0, no warnings other than the known slow-prerender retries). Tell the user to restart `next dev` afterwards.
- [ ] **Step 4: Final browser pass** (`m-shop.cjs`, admin `t10.cjs`, cart `m360.cjs`) at 1280px and 360px. Expected: all PASS; `/products` HTML size well under the 1.07MB baseline (record the number).
- [ ] **Step 5: Commit and push only when the user asks**, with the gate results in the message.
