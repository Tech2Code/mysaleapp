import type { ReactNode } from "react"
import styles from "./admin-core.module.css"

export function AdminPageHeader({
  title,
  description,
  actions,
  eyebrow,
  primaryAction,
}: {
  title: string
  description?: string
  actions?: ReactNode
  eyebrow?: string
  /** The page's main action (e.g. "Add"): sits to the right of the title on every screen size. */
  primaryAction?: ReactNode
}) {
  return (
    <header className={primaryAction ? `${styles.pageHeader} ${styles.pageHeaderWithPrimary}` : styles.pageHeader}>
      <div className={styles.headerTextCol}>
        {eyebrow && (
          <p className={styles.headerEyebrow}>{eyebrow}</p>
        )}
        <h1 className={styles.headerTitle}>
          {title}
        </h1>
        {description && (
          <p className={styles.headerDesc}>
            {description}
          </p>
        )}
      </div>
      {primaryAction && <div className={styles.headerPrimaryAction}>{primaryAction}</div>}
      {actions && (
        <div className={styles.headerActionsRow}>
          {actions}
        </div>
      )}
    </header>
  )
}
