import { RefundSummary } from "@/components/shared/refund-summary"
import { OrderStatusBadge } from "@/components/shared/order-status-badge"
import { ArrowLeftIcon, PackageIcon, ReceiptTextIcon } from "lucide-react"
import Link from "next/link"
import { AddressBook } from "@/components/account/address-book"
import { ProfileOrSettingsView } from "@/components/account/account-nav"
import { DeactivateSection, PasswordSection, PersonalDetailsSection, PrivacySection, ProfileAuthSync } from "@/components/account/profile-form"
import { ProfileHub, ProfileSectionShell, ProfileSectionTabs, type ProfileSectionSlug } from "@/components/account/profile-sections"
import { CustomerOrdersFilterBar } from "@/components/account/customer-orders-filter"
import { MyOrderCard } from "@/components/account/my-order-card"
import { CancellationNotice } from "@/components/shared/cancellation-notice"
import { CopyButton } from "@/components/shared/copy-button"
import { InvoiceDocument } from "@/components/shared/invoice-document"
import { OrderSummary } from "@/components/shared/order-summary"
import { OrderTimeline } from "@/components/shared/order-timeline"
import { PrintButton } from "@/components/shared/print-button"
import { WhatsAppIcon } from "@/components/store/brand-icons"
import { CancelOrder } from "@/components/store/cancel-order"
import { DeliveryEditor } from "@/components/store/delivery-editor"
import { PaymentPanel } from "@/components/store/payment-panel"
import { RequestReturn, ReturnRequestsPanel } from "@/components/store/request-return"
import { buttonVariants } from "@/components/ui/button"
import type { Profile } from "@/features/account/schema"
import type { Address } from "@/features/addresses/types"
import type { MyOrdersFilters } from "@/features/orders/my-orders-filters"
import { placeholderOrders } from "@/features/orders/placeholders"
import type { MyOrdersData } from "@/features/orders/queries"
import { canRequestAgain, customerStatusLine, stageInputOf } from "@/features/orders/returns"
import { shopWhatsappLink } from "@/features/orders/whatsapp"
import { STATUS_META, type Order, type OrderWithHistory } from "@/features/orders/types"
import type { StoreSettings } from "@/features/settings/types"
import type { AddressChangeRequest } from "@/features/orders/address-change"
import { DELIVERY_CHANGE_REQUESTABLE, DELIVERY_EDITABLE_BY_CUSTOMER } from "@/features/orders/transitions"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import styles from "./account.module.css"

/**
 * The signed-in customer's pages. Each is rendered by its page with real data and by its
 * loading.tsx (inside <Skeletonize>) with placeholder data, so the two always have the same layout.
 */

// ---------------------------------------------------------------- my orders

function MyOrdersEmpty({
  isFiltered,
  showAllTimeButton = isFiltered,
}: {
  isFiltered: boolean
  showAllTimeButton?: boolean
}) {
  return (
    <div className={styles.emptyOrdersBox}>
      <PackageIcon className={styles.pkgIcon40} />
      <p className={styles.emptyHeading}>
        {isFiltered ? "No matching orders" : "No orders yet"}
      </p>
      <p className={styles.emptyCopy}>
        {isFiltered
          ? showAllTimeButton
            ? "No orders found in this period. Open the filter and choose a longer period, or view all-time orders."
            : "Open the filter and try a different status, or clear your search."
          : "Orders you place while signed in appear here. Guest orders can be tracked with their order code."}
      </p>
      {(showAllTimeButton || !isFiltered) && (
        <div className={styles.emptyActionsRow}>
          {showAllTimeButton && (
            <Link href="/account/orders?period=all" className={cn(buttonVariants({ variant: "secondary" }), styles.pillBtnPx20)}>
              View all-time orders
            </Link>
          )}
          {!isFiltered && (
            <Link href="/products" className={cn(buttonVariants(), styles.pillBtnPx20)}>
              Start shopping
            </Link>
          )}
        </div>
      )}
    </div>
  )
}

export function MyOrdersView({ data, filters }: { data: MyOrdersData; filters: MyOrdersFilters }) {
  const isPeriodFiltered = filters.period !== "all"
  const skeletonNode = (
    <ul className={styles.ordersSkeletonList}>
      {placeholderOrders(3).map((o) => (
        <li key={o.id}>
          <MyOrderCard o={o} />
        </li>
      ))}
    </ul>
  )

  return (
    <section>
      <h2 className={styles.ordersHeading}>My orders</h2>
      <CustomerOrdersFilterBar
        filters={filters}
        data={data}
        emptyPeriodNode={<MyOrdersEmpty isFiltered={isPeriodFiltered} showAllTimeButton={isPeriodFiltered} />}
        emptyTabNode={<MyOrdersEmpty isFiltered={true} showAllTimeButton={isPeriodFiltered} />}
        skeletonNode={skeletonNode}
      />
    </section>
  )
}

// ---------------------------------------------------------------- one order

export function MyOrderView({
  order,
  shop,
  win,
  addressRequest = null,
  addressRequestsUsed = 0,
}: {
  order: OrderWithHistory
  shop: StoreSettings
  /** The order's latest address change request (open, or the last decision), read by the page. */
  addressRequest?: AddressChangeRequest | null
  /** How many address change requests this order has had (the limit is ADDRESS_CHANGE_REQUEST_LIMIT). */
  addressRequestsUsed?: number
  /** The return window, computed by the page (it reads the clock). */
  win: { open: boolean; until: Date | null; days?: number }
}) {
  return (
    <section className={styles.singleOrderSection}>
      <Link data-back-link href="/account/orders" className={styles.backNavLink}>
        <ArrowLeftIcon className={styles.icon16} /> All orders
      </Link>
      <div className={styles.orderDetailStack}>
        <div className={styles.orderHeaderCard}>
          <div className={styles.headerMain}>
            <div className={styles.codeRow}>
              <h2 className={styles.codeHeading}>{order.orderCode}</h2>
              <CopyButton value={order.orderCode} label="Order code" />
            </div>
            <p className={styles.placedSubtext}>Placed on {formatDate(order.createdAt)}</p>
          </div>
          <div className={styles.headerBadge}>
            <OrderStatusBadge status={order.status} returnStage={order.returnStage} paymentStatus={order.paymentStatus} audience="customer" className={styles.badgeTextSm} pulse alwaysShow />
          </div>
          <p className={styles.statusDescriptionLine}>
            {customerStatusLine(STATUS_META[order.status].description, order.returnStage, {
              canRequestAgain: order.status === "delivered" ? canRequestAgain(order.returnRequests, win.open) : undefined,
            })}
          </p>
          {order.status !== "cancelled" && (
            <div className={styles.headerActionsGroup}>
              <Link href={`/account/orders/${order.orderCode}/invoice`} className={styles.invoicePillLink}>
                <ReceiptTextIcon className={styles.icon16} /> Invoice
              </Link>
            </div>
          )}
        </div>

        {/* Progress gets the wide column; what you ordered + what you paid sits beside it. */}
        <div className={styles.orderTwoColGrid}>
          <div className={styles.leftMainCol}>
            <ReturnRequestsPanel requests={order.returnRequests} returns={order.returns} refundedInFull={order.returnStage?.key === "refunded"} orderCode={order.orderCode} />
            <RefundSummary order={order} />
            {order.cancellation && (
              <CancellationNotice cancellation={order.cancellation} paymentStatus={order.paymentStatus} audience="customer" />
            )}
            <PaymentPanel
              orderCode={order.orderCode}
              phoneLast4={order.phone.slice(-4)}
              total={order.total}
              orderStatus={order.status}
              payment={order}
              createdAt={order.createdAt}
              updatedAt={order.updatedAt}
            />
            <section aria-labelledby="progress-title" className={styles.progressCard}>
              <h3 id="progress-title" className={styles.progressTitle}>
                Order progress
              </h3>
              <OrderTimeline status={order.status} history={order.history} shipping={order.shipping} returnInput={stageInputOf(order)} audience="customer" />
              {/* Help + cancel live together, under the progress they relate to */}
              <div className={styles.progressFooterActions}>
                <a
                  href={shopWhatsappLink(shop, `Hi! I have a question about my order ${order.orderCode}.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "whatsapp", size: "lg" })}
                >
                  <WhatsAppIcon className={styles.icon16} aria-hidden="true" /> Ask about this order
                </a>
                <RequestReturn
                  orderCode={order.orderCode}
                  status={order.status}
                  items={order.items}
                  history={order.history}
                  returns={order.returns}
                  requests={order.returnRequests}
                  charges={{
                    shippingFee: order.shippingFee,
                    extraFees: order.extraFees,
                    discountAmount: order.discountAmount,
                    paidAmount: order.paymentAmount ?? order.total,
                    refundedAmount: order.refundedAmount,
                  }}
                  orderDelivery={{
                    name: order.customerName,
                    phone: order.phone,
                    address: order.address,
                    city: order.city,
                    pincode: order.pincode,
                  }}
                  window={{ open: win.open, until: win.until ? win.until.toISOString() : null, days: win.days ?? shop.returnWindowDays }}
                  whatsappUrl={shopWhatsappLink(shop, `Hi! I have a question about returning my order ${order.orderCode}.`)}
                />
                <CancelOrder
                  orderCode={order.orderCode}
                  status={order.status}
                  paymentStatus={order.paymentStatus}
                  whatsappUrl={shopWhatsappLink(shop, `Hi! I want to cancel my order ${order.orderCode}.`)}
                />
              </div>
            </section>
          </div>

          <div className={styles.rightSidebarCol}>
            <OrderSummary order={order} />

            <DeliveryEditor
              orderCode={order.orderCode}
              delivery={{
                name: order.customerName,
                phone: order.phone,
                address: order.address,
                city: order.city,
                pincode: order.pincode,
                note: order.note,
              }}
              editable={DELIVERY_EDITABLE_BY_CUSTOMER.includes(order.status)}
              requestable={DELIVERY_CHANGE_REQUESTABLE.includes(order.status)}
              request={addressRequest}
              requestsUsed={addressRequestsUsed}
              whatsappHref={shopWhatsappLink(shop, `Hi! I need to change the delivery address of my order ${order.orderCode}.`)}
              status={order.status}
            />
          </div>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- invoice (customer and admin)

/** The printable bill page. `backHref` differs for the customer and the admin. */
export function InvoicePageView({ order, shop, backHref }: { order: Order; shop: StoreSettings; backHref: string }) {
  return (
    <div className={styles.invoicePageStack}>
      <div className={styles.invoiceTopBar}>
        <Link data-back-link href={backHref} className={styles.backNavLink}>
          <ArrowLeftIcon className={styles.icon16} /> Back to order
        </Link>
        {order.status !== "cancelled" && <PrintButton />}
      </div>
      {order.status === "cancelled" ? (
        <p className={styles.cancelledInvoiceNotice}>This order was cancelled, so there is no invoice for it.</p>
      ) : (
        <InvoiceDocument order={order} shop={shop} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- profile

/** One profile section as its own page (/account/profile/personal | password | privacy | deactivate). */
export function ProfileSectionView({ section, profile }: { section: ProfileSectionSlug; profile: Profile }) {
  return (
    <ProfileSectionShell active={section} profile={profile}>
      {section === "personal" && <PersonalDetailsSection profile={profile} />}
      {section === "password" && <PasswordSection profile={profile} />}
      {section === "privacy" && <PrivacySection />}
      {section === "deactivate" && <DeactivateSection />}
    </ProfileSectionShell>
  )
}

export function ProfileView({ profile, addresses }: { profile: Profile; addresses: Address[] }) {
  return (
    <ProfileOrSettingsView
      profileContent={
        <section>
          <h2 className={styles.pageTitle}>Profile</h2>
          <p className={styles.profileHeaderLead}>Manage your personal details, contact number, and login password.</p>
          <ProfileAuthSync profile={profile} />
          {/* Phones: the list of sections. From 768px the list is hidden and Personal details opens right here under the tabs. */}
          <div className={styles.profileHubMobileOnly}>
            <ProfileHub profile={profile} />
          </div>
          <div className={styles.profileDesktopDefault}>
            <ProfileSectionTabs active="personal" profile={profile} />
            <PersonalDetailsSection profile={profile} />
          </div>
        </section>
      }
      addressesContent={
        <section>
          <AddressBook addresses={addresses} defaults={{ fullName: profile.fullName, phone: profile.phone }} />
        </section>
      }
    />
  )
}
