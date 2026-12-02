import { AdminPageHeader } from "@/components/admin/admin-page-header"
import { OrdersBrowser } from "@/components/admin/order-filters"
import { OrdersInfiniteList } from "@/components/admin/orders-infinite-list"
import { ADMIN_ORDERS_PAGE_SIZE, type OrderFilterCounts, type OrderFilters, type ReturnViewCounts } from "@/features/orders/admin-queries"
import type { Order } from "@/features/orders/types"

/**
 * The admin orders page. The page passes real data; loading.tsx passes placeholders inside <Skeletonize>.
 * `orders` is page 1 only: the list loads the following pages as the reader scrolls (OrdersInfiniteList).
 */
export function OrdersView({
  orders,
  total,
  filters,
  returnCounts,
  filterCounts,
}: {
  orders: Order[]
  total: number
  filters: OrderFilters
  /** Orders per return chip (from the same filters as the lists). Omitted in the loading skeleton. */
  returnCounts?: ReturnViewCounts
  filterCounts?: OrderFilterCounts
}) {
  // a new filter must start the list again from page 1
  const listKey = [filters.view, filters.status, filters.payment, filters.q, filters.year, filters.month].map((v) => v ?? "").join("|")
  return (
    <>
      <AdminPageHeader eyebrow="Sales" title="Orders" description={`${total} order${total === 1 ? "" : "s"} found`} />
      <OrdersBrowser
        status={filters.status}
        payment={filters.payment}
        view={filters.view}
        q={filters.q}
        year={filters.year}
        month={filters.month}
        today={filters.today}
        returnCounts={returnCounts ?? filterCounts?.returns}
        filterCounts={filterCounts}
        total={total}
      >
        <OrdersInfiniteList
          key={listKey}
          initialOrders={orders}
          total={total}
          pageSize={ADMIN_ORDERS_PAGE_SIZE}
          filters={{ status: filters.status, payment: filters.payment, view: filters.view, q: filters.q, year: filters.year, month: filters.month }}
        />
      </OrdersBrowser>
    </>
  )
}
