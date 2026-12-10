import type { Metadata } from "next"
import { CheckoutPageView } from "@/components/store/page-views"
import { getMyProfile } from "@/features/account/actions"
import { listMyAddresses } from "@/features/addresses/actions"
import { getCurrentUser } from "@/features/auth/guards"

export const metadata: Metadata = { title: "Checkout", robots: { index: false } }

export default async function CheckoutPage() {
  const [initialAddresses, initialProfile, user] = await Promise.all([
    listMyAddresses(),
    getMyProfile(),
    getCurrentUser(),
  ])
  return (
    <CheckoutPageView
      initialAddresses={initialAddresses}
      initialProfile={initialProfile}
      initialUserId={user?.id ?? null}
    />
  )
}
