import { ProfileSectionView } from "@/components/account/account-views"
import { Skeletonize } from "@/components/shared/skeletonize"
import { placeholderProfile } from "@/features/account/placeholders"

export default function Loading() {
  return (
    <Skeletonize>
      <ProfileSectionView section="deactivate" profile={placeholderProfile()} />
    </Skeletonize>
  )
}
