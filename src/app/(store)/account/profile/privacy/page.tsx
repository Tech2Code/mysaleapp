import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ProfileSectionView } from "@/components/account/account-views"
import { getMyProfile } from "@/features/account/actions"

export const metadata: Metadata = { title: "Your data & privacy", robots: { index: false, follow: false } }

export default async function ProfileSectionPage() {
  const profile = await getMyProfile()
  if (!profile) redirect("/login?next=/account/profile/privacy")

  return <ProfileSectionView section="privacy" profile={profile} />
}
