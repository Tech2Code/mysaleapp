import { Skeletonize } from "@/components/shared/skeletonize"
import styles from "./admin-core.module.css"

/** Suspense fallback for the admin auth forms (they read useSearchParams): keeps the card's height while the form hydrates. */
export function AuthFormFallback({ fields = 1 }: { fields?: number }) {
  return (
    <Skeletonize>
      <div className={styles.authFormSkeleton}>
        {Array.from({ length: fields }, (_, i) => <div key={i} data-skeleton-block className={styles.authFormSkeletonField} />)}
        <div data-skeleton-block className={styles.authFormSkeletonField} />
      </div>
    </Skeletonize>
  )
}
