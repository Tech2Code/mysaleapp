# Project conventions (read before changing anything)

See `AGENTS.md` too: this is Next.js 16 with Cache Components, so read `node_modules/next/dist/docs/` before using framework APIs.

## Read these before touching the matching area (they are NOT loaded automatically)

| Working on | Read first |
|---|---|
| Any storefront or admin UI: page layout, scroll, sticky, skeletons, toasts, header, dark mode, product photos, forms spacing | `docs/ui-patterns.md` |
| Orders, payments, refunds, returns, stock, shipping/courier, GST/invoices, pincode, dashboard numbers, promo/guest privacy | `docs/orders-and-payments.md` |
| Admin account, PIN, launch checklist, clearing test data | `docs/admin.md` |

If a task spans an area, read that file in full before editing; the rules there are mandatory.

## CSS Architecture & Styling Standards (Plain CSS Modules Only — Zero Tailwind)

100% of the application (`Storefront`, `Account`, `Admin Panel`, `Shared`, `Form`, `UI`, and `App Routes`) uses **plain CSS Modules (`*.module.css`)** with **zero Tailwind CSS**:
- **Mandatory Component + CSS Module Pairing**: Every new or updated UI component, section, modal, or page MUST be built as a modular component paired with a plain CSS Module (`*.module.css`) imported as `import styles from "./..."`. Never use Tailwind utility classes or inline styles.
- **`camelCase` Class Names Only**: All CSS Module selectors must use descriptive `camelCase` identifiers (`styles.storeHeader`, `styles.stickyFilterBar`, `styles.productCard`, `styles.paginationBar`).
- **Nearest Parent-to-Child Hierarchy**: Scope child rules under their nearest parent (`.parentBox .childItem`, max 2 levels) rather than deep chains or generic tag selectors.
- **1-Line Compact Formatting**: Write one compact CSS rule per line (`selector { prop: val; prop2: val2; }`) with **zero blank lines** between rules. Use `/* Section: ... */` comments to group sections.
- **`px` Units Only**: Use explicit `px` units for spacing, font sizes, line heights, dimensions, and radii (never `rem` or `em`).
- **Colocated Responsive `@media` Queries**: Place `@media (min-width: 640px)`, `@media (min-width: 768px)`, `@media (min-width: 1024px)`, and `@media (min-width: 1280px)` blocks at the bottom of each `.module.css` file.
- **Unified Single-File Theme Architecture (`src/styles/theme.css`)**:
  - **Storefront + Admin Shared Palette**: Defined in a single file `src/styles/theme.css` (imported by `src/app/globals.css`), with **Artisanal Terracotta** as the default and 8 WCAG AA/AAA curated presets (`terracotta`, `vermilion`, `emerald`, `indigo`, `teal`, `burgundy`, `cobalt`, `charcoal`) plus a **Custom 3-color Theme Builder** selectable from **Admin → Settings → Theme & Appearance** (`store_settings.theme_preset` + `theme_custom`, migration `0078_store_theme.sql`).
  - `src/app/layout.tsx` injects `data-theme={settings.themePreset}` on `<html>` (and an SSR `<style id="bixibay-custom-theme">` for custom themes) for zero-FOUC rendering. Admin inherits the exact same brand palette and only tightens operational density via `:root:has([data-slot="admin-layout"])` (`--radiusCard: 12px`, `--btnDefaultH: 40px`).
  - Keeping all theme tokens on `:root` / `.dark` ensures portals (Base UI dialogs, selects, popovers, dropdowns) and Sonner toasts mounted under `<body>` automatically inherit the active theme. Never hardcode screen colors in `*.module.css` — always consume semantic variables (`--background`, `--card`, `--primary`, `--tone-*`, `--toast-*`, `--shadow-color*`, `--highlight-*`, `--shade-solid`, `--backdrop-scrim*`).
- **Frosted Glass Chrome & Sticky Filter Bar**: The Storefront `Header` (`.storeHeader` in `header.module.css`) uses frosted Sky glass (`backdrop-filter: blur(24px) saturate(180%)`). In `ShopBrowser` (`shop-browser.tsx` + `product-browser.module.css`), `.stickyFilterBar` is seamless/transparent by default (`background-color: transparent; box-shadow: none`) and only applies `.stickyFilterBarStuck` (frosted glass + ambient shadow) when scrolled to its sticky threshold below the store header.
- **Ultra-Minimalistic Scrollbars**: All popups, dialogs, sheets, dropdowns, review feeds, search results, admin tables, and pages use a `3px` pill scrollbar (`scrollbar-width: thin` + `::-webkit-scrollbar { width: 3px; height: 3px; }`) in `src/app/globals.css`, `src/app/admin/admin.css`, and `src/components/store/search-dialog.module.css`.

## Forms: always use the shared inputs

All form inputs come from `@/components/form` (`src/components/form/`):

| Need | Component |
|---|---|
| Single-line text, number, date, url, password | `TextField` (`leading="₹"` / `"+91"`, `suggestions=[…]`) |
| Multi-line text | `TextAreaField` |
| Dropdown | `SelectField` (native `<select>`, pass `options`) |
| Search box | `SearchField` |
| On/off toggle | `SwitchField` |
| Single file picker (CSV import) | `FileField` (`src/components/form/file-field.tsx`) |
| Checkbox | `CheckboxField` (`src/components/form/checkbox-field.tsx`, built on `Checkbox` in `src/components/ui/checkbox.tsx`) |

Rules:
- **Never** put a raw `<input>`, `<textarea>`, `<select>` or `ui/input` / `ui/textarea` in a page or feature component. Label, hint, error text and ARIA wiring live in the shared components.
- Missing an input type? Add it to `src/components/form/` and export it from `index.ts`. Don't build a one-off.
- They work with react-hook-form: `<TextField label="Name" error={errors.name?.message} {...register("name")} />`. Use `fieldSize="md"` in the admin panel, default `lg` on the storefront, and `pill` for search/filter bars.
- The only exceptions: `ImageUploader` (a file drop-zone) and `BrandAssetsStudio` (`components/admin/brand-preview.tsx`, the logo + favicon slots in Settings) own their own `<input type="file">`. Every product image tile opens a preview `<Dialog>` on click, has a trash-icon remove button, and removing shows an "Undo" toast (6s); a photo uploaded in this visit is deleted from storage only after that window. Upload success also toasts. Logo/favicon use `BrandAssetsStudio` (drag-and-drop, Undo remove, live Light/Dark preview of phone icon / browser tab / header; previews use plain `unoptimized` `<Image>` so a fresh upload shows instantly). Brand files are never deleted from the browser (not even on unmount): the server prunes unused ones in `saveStoreSettings`. Removing an already-saved image in `ImageUploader` must ONLY update the form array (`onChange`); storage deletion happens on the server inside `saveProduct()` when the form is saved. Only newly uploaded images from the current unsaved session (`newlyUploadedRef`) are deleted from storage immediately via `deleteUnusedUpload`.
- **Next.js `<Activity>` (bfcache) form state:** Because Cache Components keeps visited routes mounted inside hidden `<Activity>` boundaries, forms that edit server records (`ProductForm`, `StoreSettingsForm`, `ProfileForm`, `AdminNameForm`, `AdminEmailForm`) must sync `reset(...)` when their server prop snapshot changes and discard unsaved dirty edits (plus any unsaved uploaded files) in an unmount cleanup effect so navigating away and coming back never shows stale unsaved changes.

- **Admin draft autosave (no data loss on refresh):** big admin forms (`ProductForm`, `StoreSettingsForm`) call `useFormDraft` (`src/hooks/use-form-draft.ts`, pure helpers in `src/lib/draft-storage.ts`). Unsaved edits autosave to localStorage (`kk-draft:v1:<adminId>:<scope>`, 7-day expiry, allow-listed non-secret `keys` only, type-checked on restore, wiped on admin sign-out). On the next visit `<DraftBanner>` offers Restore / Discard. Always call `draft.clear()` after Save and Cancel. Server-owned numbers (edit-mode `stock`, variant stock) are never drafted. `ImageUploader` gets `keepUploadsRef={draft.keepUploadsRef}` so a draft's uploaded photos are not deleted on unmount, and registers every upload (`registerUpload`, `src/lib/draft-uploads.ts`). `gcDraftUploads` deletes photos nothing uses any more (discarded, typed-over, expired, cancelled or signed-out drafts) only when no stored draft or open form mentions them, they are past a 30s grace (or belong to the draft being discarded) and no product in the DB lists them (live `products.images` overlap check; if it fails nothing is deleted). Never draft secrets (passwords, API keys).

## Other rules

- Pages stay thin; business logic goes in `src/features/<feature>/` (queries, actions, schema, types).
- **Lists are paged in the database, never loaded whole** (PostgREST silently cuts one response at 1000 rows). Admin Products = `listAdminProducts` + `loadMoreAdminProducts` + `ProductsInfiniteList`; whole-catalogue reads use `fetchAllPages`; the cart/wishlist fetch live data by id with `getLiveProducts`; `/products` and `/category` search, sort and page on the server (`getShopPage`, "Shop list" in `docs/ui-patterns.md`). Details in `docs/ui-patterns.md` ("Admin Products list", "Cart, checkout and wishlist read live data by id").
- Every Server Action validates with Zod and checks auth itself (`assertAdmin()` / `getCurrentUser()`).
- Database changes go in a new numbered file in `supabase/migrations/` (never edit an applied one). **Claude applies them itself** with the Supabase CLI (see "Database migrations" below); the user never runs them by hand. Mention in the reply which migrations were applied.
- **No shop details in code.** Name, tagline, description, SEO keywords, WhatsApp number, email/phone/city, social links, announcement banner, product-page highlight line (`highlightLine`), home badge (`heroBadge`), home headline (`heroHeadline`, comma-separated, 2nd clause highlighted), price note, GST details, invoice name/address, order-code prefix, delivery fee, free-delivery amount and UPI details are all owner-editable in **Admin → Settings** (table `store_settings`). Never hard-code them.
  - Server code: `await getStoreSettings()` (`features/settings/queries.ts`). Client components: `useStoreSettings()`. Page metadata: use `generateMetadata` + `pageMetadata(shop, …)`.
  - WhatsApp links/messages always take the settings object: `shopWhatsappLink(shop, text)`, `buildOrderMessage(shop, …)`.
  - A new owner-editable setting = a nullable column in a new migration + `types.ts` / `defaults.ts` / `schema.ts` / `queries.ts` / `actions.ts` in `features/settings` + a field in `components/admin/store-settings-form.tsx`.
  - `src/config/site.ts` keeps only deployment constants (site URL, locale, currency).
- **Logo / favicon / app icon** (`features/settings/logo.ts`, `logo-default.ts`, `lib/brand-image.tsx`): priority for the tab icon is: uploaded favicon (`favicon_url`, drawn as-is) → uploaded logo on a white badge → `public/brand/favicon.png` → `public/brand/logo.png` → glyph; for everything else (header, Apple/PWA icons, share image): (1) logo uploaded in **Admin → Settings → Theme & Appearance** (`store_settings.logo_url`, migration 0092, stored in `product-images/brand/`), (2) offline default files `public/brand/logo.png` (512×512 finished badge) and optional `public/brand/favicon.png` (64×64, tab icon only), (3) the generated gift-box glyph if neither exists. To change the default, just replace those PNGs (no code change). The upload is stored as WebP but `next/og` draws WebP blank, so `resolveOgLogo` re-encodes it to PNG with `sharp` (falls back to the default files if that fails); brand files are NEVER deleted from the browser (a hidden `<Activity>` or backgrounded phone tab used to delete a file the form still pointed at): `saveStoreSettings` deletes replaced/removed files and prunes orphans (>10 min old) on the server, and `getStoreSettings` drops a logo/favicon URL whose file returns 4xx (`brandFileReachable`) so a missing file can never break the header; and "Clear test data" skips `brand/` (`isBrandAssetPath`). One logo feeds the favicon, Apple icon, PWA icons, share image and `LogoMark`; the shop name comes from Settings. Components read `brandLogoSrc` / `brandLogoReady` from `useStoreSettings()`; the admin form uses the raw `logoUrl`.
- Motion: `LazyMotion` (the domMax chunk) is in `providers.tsx`; use `m.*` from `motion/react-m`, never `motion.*`, and never start above-the-fold content at `opacity: 0` (the server HTML must be visible). Storefront micro-interactions (`triggerFlyToCart`, `triggerFlyWishlist` in `src/store/cart.ts`, squash-and-stretch add-to-cart, wishlist burst + add/remove parabolic arcs, delayed Cart Drawer open after arc lands, `Carousel` ease-in-out glide, and `--ease-snappy` / `--ease-spring-physics` tokens in `theme-store.css`) animate compositor properties only and respect `prefers-reduced-motion`.

## Validation (one place)

`src/lib/validation/` holds every limit and format: `LIMITS`, `PATTERNS`, `FIELD_KINDS` (input masks) and the zod primitives `v` (`v.email()`, `v.phone()`, `v.utr()`…). Schemas in `features/*/schema.ts` are built from `v`; inputs get their mask with `<TextField kind="phone" />`. To change a rule, change it there once.

- No inline numbers in schemas or `maxLength`: use `LIMITS.*`. Money goes through `v.money` / `v.optionalMoney` (0..max, max 2 decimals); quantities through `v.quantity()` (1..20); tracking/AWB through `v.trackingNumber()` + `kind="trackingNumber"` (5-30 of A-Z 0-9 - / _, upper-cased); tracking links through `v.httpsUrl()`; dates through `v.isoDate()` / `v.futureDate(days)` (`todayIST()`, `addDays()` in `lib/validation/dates.ts`). Don't read the clock in a client component's render (Cache Components): validate on submit instead.
- DB mirrors: migrations 0045+ hold the matching CHECKs (tracking, UTR, amounts, stock, text lengths). A new LIMIT that has a column needs a new migration.

## Dropdowns

`SelectField` is a custom (Base UI) dropdown, not a native `<select>`. With react-hook-form use `FormSelectField` (`control`, `name`).

## Semantic CSS Module Classes & `data-slot` Hooks

Every component uses descriptive `camelCase` CSS Module classes (`styles.className`), which compile to self-documenting DevTools class names (`component-module__hash__camelCaseName`). Structural global hooks use `data-slot="..."` (e.g., `data-slot="dialog-content"`, `data-slot="sticky-save-bar"`, `data-slot="store-footer"`, `data-slot="admin-layout"`).

## Modals, popups and dialogs (unified pattern)

- **Always use the standard Dialog structure**: Every modal must use `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogBody`, and `DialogFooter` from `@/components/ui/dialog` (`ui.module.css`).
  - **Sizing & Scrolling**: `DialogContent` applies `styles.dialogPopup` (`max-height: min(90dvh, 850px)` on desktop or `mobileFullScreen` for full-screen mobile sheets), with `DialogBody` providing the scrollable middle container while keeping `DialogHeader` and `DialogFooter` pinned.
  - **Header & Close Button**: `DialogHeader` renders the title, description, and an accessible 'X' close button (`showCloseButton`). Close triggers in header/footer must always have `type="button"` so they do not inadvertently trigger form submit inside `<form>`.
  - **Form Fields inside Modals**: Use standard shared form components from `@/components/form` (`TextField`, `TextAreaField`, `SelectField`, `SwitchField`) inside `FIELD_STACK` or `FIELD_GRID` (`form.module.css`).
  - **Footer Action Buttons**: Footer buttons must use pill styling (`border-radius: 9999px` via CSS Module class) and pair text with an action icon (`XIcon`, `CheckIcon`, `SendIcon`, `Trash2Icon`, `Loader2Icon`).
  - **Swipe to dismiss (phones)**: `Sheet` always, and `Dialog` only with the opt-in `swipeToClose` prop (promo offers), use `useSwipeDismiss` (`src/hooks/use-swipe-dismiss.ts`): drag toward the docked edge, closes past 30% or on a flick, else springs back; touch only, ignores scrollable children, vetoed while the admin PIN lock is on.
  - **Mobile Hardware/Swipe Back on Multi-Step Flows (Mandatory)**: Every multi-step modal MUST pass `onBackStep` to `<Dialog>`, and every full-page multi-step wizard (e.g., `/checkout`) MUST use the shared `useStepHistory` hook (`src/hooks/use-step-history.ts`) so mobile hardware/swipe Back and browser Back move cleanly step-by-step (`3 → 2 → 1 → exit`) instead of exiting the page immediately.
- **Confirmations**: **Never build custom inline "Are you sure?" confirmation dialogs.** Always reuse `<ConfirmDialog>` (`components/shared/confirm-dialog.tsx`):
  - Any click that changes data and is hard to undo opens `<ConfirmDialog>` first: cancel, delete, refund, verify/reject payment, status change, pickup, withdraw request, sign out.
  - Not for add-to-cart, wishlist, filters, or forms saved with `StickySaveBar`.

## Database migrations (Claude applies them)

- The Supabase CLI is logged in and linked to the **production** project (`nepfgwfunxebhsfrfxeb`); there is no staging. Always pass `--remote` (without it the CLI targets a local Docker stack that isn't running).
- Flow: write `supabase/migrations/00NN_name.sql`, read it, run `npx --no-install supabase db push --remote --dry-run` (its own command), read the output, then `npx --no-install supabase db push --remote --yes` (its own command, never chained with the dry run). Then verify against the real DB (see below).
- Migrations 0001–0106 are applied (0106 = `store_settings.announcements` jsonb list of banner messages (text, on/off, pages; first enabled one matching the page group wins; max 5; edited in Admin → Settings → Announcements via `AnnouncementsEditor`, helpers in `features/settings/announcement.ts`; visitors can dismiss, remembered per message; the old single-banner columns from 0104/0105 are no longer read); 0103 = `order_search_text` also matches the order total and IST date; 0102 = `order_search_text(orders)` computed column used by the server-side My orders search; 0101 = `dashboard_stats`: dashboard Orders = paid orders (same set as revenue) + `current.unpaid`, see `docs/orders-and-payments.md`; 0100 = `shop-browse` rate-limit scope (now unused); 0099 = owner-editable `store_settings.hero_headline`; 0098 = `live-products` rate-limit scope for the public `getLiveProducts`; 0097 = `category_order_counts(p_days)` RPC, per-category paid-order counts for ranking storefront collections; 0096 = customer UTR changes: `orders.payment_window_started_at` + `payment_reference_history`, max 3 changes per 72h window, see `docs/orders-and-payments.md`; 0095 = optional owner-uploaded `store_settings.favicon_url`; 0094 = owner re-submitting a still-`submitted` UTR keeps the first submitted time (cannot renew the 72h window); `confirm_gateway_payment` refuses a payment whose gateway order id is not the one the order opened (`GATEWAY_MISMATCH`, stored in `unreconciled_payments`); 0092 = owner-uploaded store logo `store_settings.logo_url`; 0093 = payment-flow audit: `submitted` UTR orders auto-cancel after 72h, gateway failures no longer renew the unpaid window, duplicate-UTR race maps to `DUPLICATE_REFERENCE`, `unreconciled_payments` table for webhook money that matched no order; 0089 = second-audit hardening: spam guard counts unverified payments, customer edits no longer renew the 24h unpaid expiry, rate-limit overflow bucket; 0090 = `fill_profile_if_empty` RPC; 0091 = per-caller `promo-check` + whole-shop `promo-global` rate-limit scopes). Never edit an applied file; fix forward with a new one. Re-running an old file reverts newer function bodies (`create or replace`).
- **Gmail App Password SMTP & Email System (`src/features/email/`, migrations 0070–0071)**: Configured in **Admin → Settings** (`EmailSettingsCard` + `public.email_settings`, admin-only RLS, AES-256-GCM encrypted App Password, never returned to clients). Drives customer & admin forgot/reset password, password-updated alerts, signup welcome/verification emails, and live SMTP test emails via Nodemailer (`smtp.gmail.com:465`), with automatic fallback to Supabase Auth when disabled. All 5 token/mailer `SECURITY DEFINER` RPCs enforce server-only `p_server_secret` SHA-256 verification (`server_rpc_secret_hash`) to block direct `anon` browser calls.
- SQL conventions: `security definer` functions set `search_path = public, pg_temp`, check `is_admin()` inside, `revoke ... from public, anon` and grant only what is needed. `orders.status` is an enum: compare with `status::text` against text params. Lock order everywhere is **order row first, then products in id order**.

## Verifying against production (no staging)

- Use throw-away Node scripts in the scratchpad (supabase-js from `node_modules`, URL and anon key read from `.env`, never printed). For test logins ask the user; don't write passwords into the repo or memory.
- Only create clearly marked test data (customer name "AUDIT TEST", products "AUDIT TEST …"), delete it in a `finally`, and check that real products' stock is unchanged. Never run `admin_reset_data`.
- Browser checks: install Playwright in the scratchpad (not in the project); the user's `next dev` runs on port 3000.

## Tests & Pre-Push Documentation Sync

- `npm run test` (Vitest, node env, `TZ=America/Los_Angeles` so IST-independence is real, 67 test files / 1187 tests). Tests sit next to the code (`*.test.ts`) and cover the pure modules: pricing, transitions, returns, deadline, dashboard-range, reasons, `paymentDisplay`, `payment-gateway`, email crypto/templates/mailer/flows, UX/flow audits, location states, scroll-reset, validation. Always run `npx --no-install tsc --noEmit --incremental false` (never rely on cached `tsconfig.tsbuildinfo`), `npm run lint`, and `npm run test` before delivering any task or pushing, and audit all callers/usages in the file when removing or changing an import.
- **Mandatory Pre-Push Doc Update:** Before every `git push`, always review and update the existing documentation files (`README.md`, `CLAUDE.md`, `docs/ui-patterns.md`, `docs/orders-and-payments.md`, `docs/admin.md`, `google-indexing.md`, `supabase-production-db-setup.md`, `payment-gateway-setup.md`, `scripts/db-integration/README.md`) so architecture, conventions, migration numbers, and test counts stay 100% in sync with the codebase.
- A rule that exists in both TS and SQL (pricing, return window, cancel statuses, the awaiting-payment predicate) must be changed in both; the SQL is the source of truth.

## Separate admin and customer sessions

- Admin (`/admin/*`) and customers use DIFFERENT Supabase auth cookies (`sb-<ref>-admin-auth-token` vs the default `sb-<ref>-auth-token`), so both can be signed in in one browser. `proxy.ts` sets the `x-kk-area` request header (always overwritten; `/auth/callback` uses its `next` target); `getServerSupabase()` reads it, `getBrowserSupabase()` picks by `location.pathname` (helpers in `lib/supabase/config.ts`). Never create a Supabase client by hand.
- Never `.upsert()` the `profiles` row: `authenticated` only has column UPDATE on `(full_name, phone, avatar_url)` (migration 0061) and PostgREST puts `id` in the conflict SET. Use `saveProfileFields()` (`features/account/profile-row.ts`).
- `DialogOverlay`/`SheetOverlay` pass `forceRender`: Base UI otherwise drops the backdrop of a dialog opened inside another dialog (ConfirmDialog over the mobile full-screen settings dialog).
- **Section hubs (never a full-screen Dialog per section).** Customer profile: `/account/profile` is a list of `<Link>` rows (`ProfileHub`), each section is its own server-rendered route (`/account/profile/personal|password|privacy|deactivate`, frame = `ProfileSectionShell`, Back link `data-back-link` on phones, tabs from 768px), each with its own `loading.tsx` reusing `ProfileSectionView`. Admin Settings / Account / Launch: one page, `?section=` read on the SERVER (`searchParams` → `initialSection`) and `useSectionNav` (`hooks/use-section-nav.ts`) toggles `data-detail="open|closed"` on `.settingsWorkspace`; CSS shows the list or the section on phones and both on desktop (≥960px). A refresh therefore renders the same screen with no flash. Phones push one history entry when a section opens so Back returns to the list.
- "Your data & privacy" export has 3 formats (HTML / JSON / CSV) via `exportMyAccountData(format)`; admin "Reject payment" is a popup `<Dialog>`, not an inline box.
- `getCurrentUser` / `isAdminUser` are wrapped in React `cache()` (once per request). Don't read the user after changing the session inside the same request.

## Rate limiting and abuse

- `src/features/security/rate-limit.ts` → `limited(scope, extra?)`, called BEFORE the RPC in guest order actions, `placeOrder`, admin login and the pincode lookup. The limits live in the DB function `check_rate_limit(p_scope, p_key)` (migration 0021), never in the caller. Add a scope there (new migration) before using a new one.
- The IP comes from `x-vercel-forwarded-for` / `x-real-ip` / `x-forwarded-for`, is hashed with `RATE_LIMIT_SALT` (**must be set in production**; the local `.env` has one) and is never stored raw. The limiter fails open if it errors.
