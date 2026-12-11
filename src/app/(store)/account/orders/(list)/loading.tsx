import { MyOrdersView } from "@/components/account/account-views"
import { Skeletonize } from "@/components/shared/skeletonize"
import { DEFAULT_CUSTOMER_PERIOD } from "@/features/orders/customer-period"
import { placeholderOrders, PLACEHOLDER_TODAY } from "@/features/orders/placeholders"

export default function Loading() {
  return (
    <Skeletonize>
      <MyOrdersView
        data={{ orders: placeholderOrders(3), total: 3, outside: [], counts: { all: 3, active: 1, delivered: 1, cancelled: 1, refund: 0 } }}
        filters={{ period: DEFAULT_CUSTOMER_PERIOD, status: "all", q: "", today: PLACEHOLDER_TODAY }}
      />
    </Skeletonize>
  )
}
