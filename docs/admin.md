# Admin account and launch (moved from CLAUDE.md)

Admin-only flows. CLAUDE.md points here.

## Admin account and launch

- `/admin/account`: name, login email (Supabase emails a confirmation link), password (re-checks the current one). `/admin/forgot-password` and `/admin/reset-password` are the reset flow. Schemas live in `features/auth/account-schema.ts`.
- `/admin/launch`: launch checklist and "clear test data" (orders / customers' saved data / catalogue + photos) via RPC `admin_reset_data`. Settings (including the uploaded shop logo in `product-images/brand/`, which the catalogue photo wipe skips) and the admin login are never touched.
- Reading the clock (`new Date()`) in a page needs `await connection()` first (Cache Components).

## PIN lock screen (how it behaves)

Works like Windows lock: **nothing is lost**. Open dialogs, unsaved edits, scroll and the URL stay exactly as they were and are there again after the unlock.

- The lock screen is `AdminPinGate` (`components/admin/admin-pin-gate.tsx`), mounted at the top of `app/admin/(panel)/layout.tsx` (not inside the top bar, so its blur covers the whole viewport). State, live events and timers live in `components/admin/admin-pin-sync.ts`.
- **Lock is instant**: `lockAdminNow()` flips every listener first (gate, menu, other tabs via localStorage once the server answered) and stamps the cookie in the background through a plain `fetch` to the route handler `app/admin/lock-screen/route.ts` (NEVER a Server Action: Next.js re-renders the current page after any action that sets a cookie, and that refresh would hit `requireAdmin()`, redirect to `/admin?return=…` and wipe the open dialogs). Rolled back with an error toast if the server refuses). No loader, no toast, no `revalidatePath`, no reload. Shortcut: **Alt+Shift+L** (menu item + top-bar lock button).
- **The page underneath is frozen, not removed**: the gate sets `inert` on its sibling shell elements (nothing can be clicked, typed or tabbed; focus is restored after the unlock), `globals.css` hides `[data-slot=admin-main]` and every dialog/sheet except the gate's own (`data-pin-gate`), and `ui/dialog.tsx` + `ui/sheet.tsx` ignore close requests while `isAdminScreenLocked()` (so a click or Esc on the lock screen cannot dismiss a dialog that has unsaved edits).
- **Security model:** the server is the lock. While locked, `requireAdmin()` redirects every new page request and `assertAdmin()` refuses every action, so no new data or change can be fetched. Data that was ALREADY in the open page stays in the browser's memory/DOM (that is what makes a lossless lock possible) and could be read with DevTools by someone at the unlocked browser; that is the accepted trade-off. Do not rely on the lock against someone with DevTools access.
- **A page loaded while locked** (reload or new tab) is the empty lock page: `requireAdmin()` redirects to `/admin?return=<screen>` (path from the `x-kk-path` header set in `proxy.ts`, validated by `safeAdminReturnPath`); the gate remembers the screen in `sessionStorage`, shows its URL in the address bar (`history.replaceState`) and the unlock does a full navigation (`window.location.replace`) to it, because the router only knows `/admin`. State of a page that was reloaded is gone, as with any reload.
- A server snapshot rendered before a local lock never undoes it (`useAdminPinState`).

## Catalogue: the Products list

- **Admin → Products** opens with the first 24 products; scroll for more. Use the chips (All, Active, Hidden, Featured, Low stock, Sold out), the Category dropdown and the search box (name or slug, every word must match). The numbers on the chips follow the chosen category. Filters live in the URL, so a refresh or the browser Back button keeps them. The technical rules are in `docs/ui-patterns.md` ("Admin Products list").

## Catalogue: bulk CSV import and SEO

- **Admin → Products → Import CSV** (`components/admin/product-import-dialog.tsx`, server action `importProducts` in `features/products/actions.ts`, pure mapping in `features/products/import-csv.ts`). The client parses the file and sends 100 rows per call (max 5000 rows / 5 MB). Required columns: `name, category, price, stock`; optional: `mrp, image_urls, short_description, description, highlights, weight_grams, shipping_class, slug, seo_title, seo_description` (`|` separates several highlights/images). Every row goes through `productSchema` and lands **inactive** (a draft); bad rows are listed with their row number and skipped, never dropped silently.
- Category must match an existing category name or slug. Duplicate slugs get `-2`, `-3`. Photos must already be in our storage (`productSchema` rule): leave `image_urls` empty and add photos in the product form before activating.
- SEO is auto-filled when blank: `seoTitle = "<name> | <shop name>"` (max 70, falls back to the name alone), `seoDescription` = the short description or `Buy <name> online in <category> at <shop name>…` (max 160). Shop name always comes from Settings.
- Naming pattern for a good listing: product type + key attribute + size/count (e.g. `Steel Kadhai 3 L`), one primary category, a unique short description.
