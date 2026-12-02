# Orders, payments, returns and tax (moved from CLAUDE.md)

Mandatory rules for the order lifecycle, money and shipping. CLAUDE.md points here; read this before touching these areas.

## Pincode

Every pincode field fills the `City / District` and `State` via `usePincodeLookup` (`components/shared/use-pincode-lookup.ts`, server action `features/location/actions.ts`, India Post free API) and displays a green verified match indicator (`✓ {City}, {State} — filled from pincode`). `City / District` and `State` are separate fields in forms (State is a `FormSelectField`, `v.state()`); the DB has no `state` column, so the server joins them into `city` as "City, State" (`joinCityState`) and forms split it back (`splitCityState`), both in `features/location/states.ts`. Autofill never overwrites a custom value the user typed unless the pincode itself is changed.


## "Other" reasons and guest privacy

- Any reason dropdown with an "Other" (customer cancel, admin cancel, return request) needs a comment: use `otherNeedsDetail()` from `features/orders/reasons.ts` in the form **and** in the zod schema.
- The guest track page (`/track`, found with code + last 4 digits) shows status, timeline, items (name × qty), pay-now/verifying cards and, when a return exists, the `<RefundSummary>`. No receipt, no address. The `track_order` RPC (migration 0014) masks the UTR and withholds payment details and the delivery address unless the caller is the signed-in owner. Anything private goes in `/account/orders/[code]`.


## Tax, GST and invoices (owner flips one switch)

- The shop starts **not GST-registered**: no tax line anywhere, the bill is a **Bill of Supply** and says no tax is charged. Prices are always the final amount the customer pays.
- Admin → Settings → **Tax & invoices**: switch "I am registered under GST" on, enter GSTIN (`GSTIN_PATTERN` in `features/settings/schema.ts`) and the one GST rate that is already included in prices. Nothing else changes in code or deploys: the bill becomes a **Tax Invoice** (GSTIN, taxable value, GST included) and product pages show "Inclusive of all taxes". The form and DB both refuse registered without GSTIN + rate.
- Everything tax-related reads `features/settings/tax.ts` (`gstActive`, `priceNote`, `invoiceTitle`, `gstIncluded`). Never hard-code "Inclusive of all taxes" or a GST rate in a component. The owner's own `priceNote` text always wins. Invoice name/address fall back to shop name and city/state.
- The bill itself is `<InvoiceDocument>` (`components/shared/invoice-document.tsx`), shown at `/account/orders/[code]/invoice` and `/admin/orders/[id]/invoice` (noindex, not for cancelled orders, print / "Save as PDF" via `<PrintButton>`; `globals.css` prints it black on white and hides everything else). Guests have no invoice. Historical orders use `orders.tax_snapshot` (migration 0046) so seller & GST settings are frozen at the moment the order was placed.
- Limits to revisit with a CA: one GST rate for the whole shop (no per-product rate), no CGST/SGST/IGST split (the DB has no customer state), the invoice number is the order code (not sequential).


## Admin orders lists and dashboard

- Dashboard tiles link to `/admin/orders?view=<id>`. A view is defined once in `features/orders/views.ts` and `applyOrderView()` in `admin-queries.ts`; the tile count and the list both use it.
- Filters (`OrdersBrowser`, `DashboardRangeShell`) are optimistic: chips switch immediately, a `<Skeletonize>` placeholder (real table/dashboard with placeholder data) shows while loading, the user can pick again at once. Use the top `RouteProgress` bar for page navigation only, not filters.
- Dashboard range lives in the URL (`?range=7d|30d|90d|month|last-month|year|all` or `?from=&to=`); see `features/orders/dashboard-range.ts`.


## Order lifecycle (one rule set)

- `features/orders/transitions.ts` is the only place that says which status can follow which (`NEXT_STATUSES`), who can cancel and when, and the cancel reasons. The admin dropdown, the client check and the server action all use `checkTransition()`; never re-implement a rule in a component. Example: "Shipped" needs a courier name; "Confirmed" and later need a paid payment; "Cancelled" is never picked from the dropdown.
- Cancelling goes through `cancelOrder` (customer RPC `cancel_order`, until packed) or `cancelOrderAsAdmin` (until shipped), always with a reason. Show the result with `<CancellationNotice>`; a paid order shows "refund due" until the payment is marked Refunded.
- Order ids shown to people get a `<CopyButton>`.
- **Finished orders are locked.** Delivered and cancelled orders can't change shipping, items, prices, customer/address or status (`features/orders/locking.ts` for the UI note + server refusal; DB trigger `lock_finished_orders`, migrations 0023 & 0046, allow-lists `payment_*`, `refunded_*`, `refund_reference`, `stock_*`, `updated_at`, `user_id → null`, plus controlled 1-step admin revert `delivered -> shipped` via `revert_order_status` when no returns/refunds exist). Still allowed: the private admin note, payments/refunds, returns. Payments: `payment_status` never moves away from `paid` (except to `refunded`) or `refunded` on any order, and on any refunded order or a delivered/cancelled paid order the amount, paid time and UTR are frozen (`features/orders/payment-rules.ts`, form + `updateOrderPayment` + trigger `guard_payment_status`, migrations 0024 & 0046). A new column on `orders` is locked on finished orders until added to the trigger's list.
- **Return stage** (`returnStage()` in `features/orders/returns.ts`) is the ONE derived state for a return (requested → approved [pickup scheduled for `pickup_date`] → picked up [`picked_up_at`] / rejected / withdrawn → received → partly refunded / refunded). `orders.status` stays `delivered`. Show it with `<ReturnStageBadge>`; the return steps are NOT a separate card, they continue the order timeline after Delivered (`<OrderTimeline returnInput audience>`, steps from `returnTimeline()`: requested → approved → pickup scheduled (date) → pickup successful → received → refund) (admin wording vs `customerLabel`; customer/guest text never has amounts); list queries must embed `return_requests` + `order_returns` for `Order.returnStage` to be set. WhatsApp: `buildStatusUpdateMessage(…, { returnStage })`.


## Stock, unpaid orders and returns

- Stock is **reserved when the order is placed** (`create_order`, migration 0010) and given back once if the order is cancelled. The `stock` number is the sellable amount; dispatch does not change it.
- Unpaid orders (status pending, payment pending/failed) are cancelled automatically after `store_settings.unpaid_order_expiry_hours` (default 24, 0 = never) by `expire_unpaid_orders()`, run every 15 minutes by pg_cron. The expiry window is measured from `greatest(created_at, updated_at)` (migration 0046 and `paymentDeadline()` in `features/orders/deadline.ts`) so a rejected UTR gives the customer a full fresh window to resubmit. An order where the customer already submitted a UTR is never auto-cancelled. Cancellation `by` can be `system`.
- Admin stock edits are **deltas**, never absolute: the product form sends the stock it loaded (`expectedStock`) and `saveProduct` applies `new − expected` to the CURRENT stock through the `adjust_product_stock` RPC (migration 0015), so an edit can't wipe stock a customer just reserved. New products are a plain insert.
- Returns: `record_order_return()` (admin only, delivered orders). Per item the admin chooses "Back into stock" (resellable) or not (damaged). Rows live in `order_returns`; show them with `<ReturnsList>`.


## Return requests

Customer flow: delivered order → **Request a return** (inside `store_settings.return_window_days` of delivery, default 7; 0 = off) → admin **approves** (with pickup/shipping instructions) or **rejects** (reason required) → when the goods arrive the admin **records the return** from the approved request (`record_order_return` with `p_request_id`), choosing per item whether it goes back into stock → the request becomes `received`.
- One open request per order (DB unique index). The customer can withdraw it until it is reviewed.
- Rules live in `features/orders/returns.ts` (window, returnable quantities, reasons); the DB enforces the same (migration 0012). RPCs: `request_return`, `withdraw_return_request` (guests verify their full 10-digit mobile number via `p_phone` in migrations 0046 & 0050; signed-in owners match `auth.uid()`), `decide_return_request` (admin).
- Return views (one definition each in `orderViewFilter()`, used by the list, the dashboard tiles AND the chip counts `getReturnViewCounts()`): `return-requests` (waiting for a decision), `returns-to-receive` (approved, goods not back), `return-refund-pending` (a return recorded without a refund, payment still paid), `returns-refunded`. The admin orders list has a chip row for them (`RETURN_VIEWS`, `scroll-row`); ids are capped at `RETURN_VIEW_ID_LIMIT` (100, newest) because they travel in one URL.
- A return recorded without a refund can be refunded later per return: `refund_return` RPC (migration 0024) via `refundReturn` / `<RefundReturnButton>` in the admin returns list. It keeps `order_returns.refunded / refund_amount` and `orders.refunded_amount` in step (same bookkeeping as ticking "I have refunded these items"). A refund through the payment card (`refund_order`) is cash only and does not mark any return refunded.
- A rejected request shows as a badge in lists for `REJECTED_BADGE_DAYS` (7) after the decision, then only in the order's detail/timeline. After a rejection the customer can send a NEW request while the window is open (`canRequestAgain()`; the DB only forbids two OPEN requests). Customer-facing status lines come from `customerStatusLine()` (never "Delivered — enjoy!" while a return exists, never amounts). Request-status pills use `requestStatusMeta()`, the same copy table as the stages.
- The admin can tell the customer on WhatsApp after deciding (`buildReturnDecisionMessage`).

- Pickup (migration 0025): approving needs a pickup date (`decide_return_request(…, p_pickup_date)`); the admin marks "Pickup successful" (`mark_return_picked_up`, behind a confirm). Every admin action that changes an order or return must call `revalidatePathsForCustomer()` (admin-actions.ts) so the customer order pages and `/track` don't show a stale status.

- Recording a return (any way) closes the order's approved request (inside `record_order_return`, migration 0027; a trigger version in 0026 broke "record from request" and was dropped), so the stage can't stay on "Pickup scheduled" after the goods came back. Return UI is ONE card per side ("Returns": requests as tiles, then `<ReturnsList bare>` "Items received back"): admin `AdminReturnRequests` (`#returns`, linked from the locked Fulfilment card), customer `ReturnRequestsPanel`. On a delivered order the admin Fulfilment **status dropdown** (`ReturnStatusControl`) is the ONE place for every return step (approve/reject, pickup successful, items received, refund); the Returns card only displays. Don't add return action buttons elsewhere. The admin Fulfilment controls are sticky (`md:sticky-admin`) next to the long timeline.


## Refunds are items only, one badge per order

- A return refunds the **price of the returned items only**; delivery and other charges are never refunded (SQL: `record_order_return` / `refund_return`, migration 0028; TS: `features/orders/refund.ts`). `refunded_amount` therefore ends below the amount paid when charges were paid. Show it with `<RefundSummary>` (paid, per-item refund, "Not refunded" charges, "You get back") on the customer order page, `/track` (guests too: this is the one priced block they see, no address or payment details), and the admin order page; `RequestReturn` shows a live "You will get back" estimate. Stage text (badges, status lines) still has no amounts.
- Show ONE badge per order with `<OrderStatusBadge>` (latest thing: return stage, else payment needing attention while pending, else order status). Don't stack StatusBadge + ReturnStageBadge + PaymentBadge. The payment card and the orders table payment column still use `PaymentBadge` on their own.

- A return recorded from a customer request takes back ONLY the requested items and quantities (dialog lists just those; `record_order_return` raises `NOT_IN_REQUEST`, migration 0029). The no-request option in the status dropdown is labelled "Return received (no request)" and exists only for goods agreed outside the app.

- Rules added by the audit (migration 0030): a request must be `approved` before goods can be recorded from it; a cancelled order whose payment is `submitted` may still be marked paid so it can be refunded; every later order step needs a `paid` payment (a refunded order can only be cancelled); pickup dates must be real dates within today..+90 days (IST); `dashboard_stats` revenue = amount received minus refunds. Password reset is rate limited (`password-reset` scope, migration 0040) and `admin_reset_data` is not callable by anon.


## Courier details

Courier / AWB / tracking link / expected date are entered ONLY in `<CourierDialog>` (`components/admin/courier-dialog.tsx`): opened by "Add details" when the status dropdown is on Shipped, and by the Edit button on the shipping card (`CourierEditButton`, shown on a shipped order). No inline courier form in Fulfilment. Keep the dialog outside any parent `<form>` (React bubbles submit through portals).


## Dashboard range

Default is the current **financial year** (April–March, India), compared with the same stretch of last year. Other options: this month, a particular month (`?month=YYYY-MM`), custom dates (spans over ~3 years and impossible dates like `2026-02-31` are ignored and fall back to the default). See `features/orders/dashboard-range.ts`.


## Refunds, stock cache, dashboard numbers

- Refunds: the `refund_order` RPC (admin only) is the one path for "mark refunded"; a partial refund keeps `payment_status = 'paid'` with `refunded_amount > 0`. `record_order_return` decides "fully refunded" from the value of items refunded and adds item value to `refunded_amount`.
- The catalogue cache (`getActiveProducts`) is `cacheLife("minutes")` because stock also changes from pg_cron expiry, which can't call `updateTag`. Server actions that change stock (place order, cancel, record return) call `updateTag(CACHE_TAGS.products)`.
- The dashboard reads one RPC, `dashboard_stats` (revenue net of refunds, top products net of returns). Don't reintroduce per-row downloads. Since migration 0079 it returns a pool of 20 top products; `TopProductsCard` ranks it by revenue or units and cuts Top 5/10/20 on the client.
- **Promo codes (`promo_codes`, admin-only RLS):** **One promo code per order**: `create_order` takes a single `p_promo_code`, locks that row (`for update`), checks active / expiry / `max_uses` / minimum, increments `used_count` atomically and gives it back when the order is cancelled; the checkout UI says so and a second code replaces the first with a toast. the discount is always a whole rupee rounded UP (`computePromoDiscount` in TS and SQL `compute_promo_discount`, migration 0081; the ₹1-payable floor and the admin max cap still win), so "You save" never shows paise. Customers never read the table. A code is typed in, or listed under "Offers & promo codes" at checkout when the admin switched on **Show to customers** (`is_public`, migration 0080, default off). The list comes from the RPC `list_public_promo_codes()` (public + active + not expired by India date + not used up; no `used_count`/`max_uses`) through the `listPublicPromoOffers` server action; applying still goes through `validate_promo_code` / `create_order`, so a stale list can't give a wrong discount. Offer ranking and "You save ₹X" use `computePromoDiscount` (`features/settings/promo-offers.ts`). Admin: `PromoCodeManager` (`components/admin/promo-code-manager.tsx`) can Edit every field except the code (`updatePromoCode`: a NEW expiry must be today or later, a usage limit can't go below `used_count`) and **Extend** validity (`extendPromoCode`: +7/+30/+90 days counted from the current end date, or from today once expired; a custom date; or no expiry; optionally re-enables a disabled code). A code is valid THROUGH its expiry date; rules live in `features/settings/promo-expiry.ts` (mirrors the SQL `expires_at < today`).
- Admin status / payment / cancel updates are compare-and-set (`.eq("status", …).select("id")`, plus `expectedStatus` from the client for status changes) so a stale tab can't overwrite a newer state.
- **Dual-Mode Payments (`manual_upi` default vs. `gateway`):** `store_settings.payment_mode` defaults to `'manual_upi'` (₹0 fee, `v.utr()` 8–35 chars). When switched to `'gateway'` (with `SUPABASE_SERVICE_ROLE_KEY` + provider env keys configured, see `payment-gateway-setup.md`), checkout uses `createGatewayCheckoutSession` → `openGatewayCheckout` → `verifyGatewayPayment` + `POST /api/webhooks/payment` (`confirm_gateway_payment` / `record_gateway_failure` `service_role`-only RPCs in migration `0062`), storing `orders.payment_gateway` and `orders.gateway_order_id` (both guarded in `guard_payment_status` / `lock_finished_orders`) and supporting 8–64 char gateway payment/refund IDs (`v.gatewayRef()`).


- **"Needs action" is the one definition of work waiting on the admin (migration 0082).** SQL function `needs_action(orders)` (computed column, `orders?needs_action=is.true`) is true for: payment submitted, new paid order (pending, payment not pending/failed), confirmed/packed, cancelled with a paid/submitted payment (refund to send), a return request in requested/approved, and a recorded cash return whose refund is unsent. TS twin for wording only: `adminActionNeeded()` (`features/orders/action-needed.ts`; keep both in step). It drives (1) the `needs-action` view / "Needs action" tab (newest first, any date; a bare `/admin/orders` opens it when the count is above 0, "All orders" is `?tab=all`), (2) the "N orders outside this period still need your action" note on All orders. **"All orders" is strictly the chosen Year/Month** (no hidden extras), so the period chip always tells the truth. Rows show a "To do: … · waiting 2d" chip (amber after 24h, red "Overdue" after 72h).
- **The menu "Orders" badge counts NEW orders only** (`OrdersBadge`): pending orders (`getNewOrderIds`) minus the ones this browser already opened (`features/orders/seen-orders.ts`, the same list as the row "New" chip). It rises on a fresh order (pulse) and falls as orders are opened; it re-checks on page change, focus and every 45s. "Work waiting" is the Needs action tab, not the badge.
