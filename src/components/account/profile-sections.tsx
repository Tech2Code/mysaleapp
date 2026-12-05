import { ChevronLeftIcon, ChevronRightIcon, KeyRoundIcon, ShieldCheckIcon, UserIcon, UserXIcon, type LucideIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"
import { SegmentedTabs } from "@/components/shared/segmented-tabs"
import type { Profile } from "@/features/account/schema"
import { cn } from "@/lib/utils"
import styles from "./account.module.css"

export type ProfileSectionSlug = "personal" | "password" | "privacy" | "deactivate"

type SectionDef = {
  slug: ProfileSectionSlug
  title: (profile: Profile) => string
  meta: (profile: Profile) => string
  navLabel: string
  icon: LucideIcon
  danger?: boolean
}

/** One definition drives the hub list, the section tabs, the sidebar sub-links, and every section page's title. */
export const PROFILE_SECTIONS: readonly SectionDef[] = [
  {
    slug: "personal",
    navLabel: "Personal details",
    title: () => "Personal details",
    meta: (p) => p.fullName.trim() || p.email || "Name, email & phone",
    icon: UserIcon,
  },
  {
    slug: "password",
    navLabel: "Password",
    title: (p) => (p.hasPassword === false ? "Set account password" : "Password & security"),
    meta: (p) => (p.hasPassword === false ? "Add a password for email sign-in" : "Change your login password"),
    icon: KeyRoundIcon,
  },
  {
    slug: "privacy",
    navLabel: "Data & privacy",
    title: () => "Your data & privacy",
    meta: () => "Download a copy of your account data",
    icon: ShieldCheckIcon,
  },
  {
    slug: "deactivate",
    navLabel: "Deactivate account",
    title: () => "Deactivate account",
    meta: () => "Temporarily disable sign-in on this account",
    icon: UserXIcon,
    danger: true,
  },
]

export const profileSectionHref = (slug: ProfileSectionSlug) => `/account/profile/${slug}`

/** /account/profile: the list of sections. Every row is a real link to its own page (server-rendered, prefetched, refresh-safe). */
export function ProfileHub({ profile }: { profile: Profile }) {
  return (
    <nav aria-label="Profile sections" className={styles.profileHub}>
      {PROFILE_SECTIONS.map((s) => {
        const Icon = s.icon
        return (
          <Link key={s.slug} href={profileSectionHref(s.slug)} className={cn(styles.profileHubRow, s.danger && styles.profileHubRowDanger)}>
            <span className={cn(styles.profileHubIcon, s.danger && styles.profileHubIconDanger)} aria-hidden>
              <Icon className={styles.icon18} />
            </span>
            <span className={styles.profileHubText}>
              <span className={styles.profileHubTitle}>{s.title(profile)}</span>
              <span className={styles.profileHubMeta}>{s.meta(profile)}</span>
            </span>
            <ChevronRightIcon className={styles.profileHubChevron} aria-hidden />
          </Link>
        )
      })}
    </nav>
  )
}

/** The row of section tabs shown from 768px to 1023px (phones use the hub list + Back link; from 1024px the sidebar nav lists the sections). */
export function ProfileSectionTabs({ active, profile }: { active: ProfileSectionSlug; profile: Profile }) {
  return (
    <div className={styles.profileTabsDesktopOnly}>
      <SegmentedTabs
        variant="pills"
        role="navigation"
        ariaLabel="Profile sections"
        value={active}
        items={PROFILE_SECTIONS.map((s) => {
          const Icon = s.icon
          return { value: s.slug, label: s.title(profile), href: profileSectionHref(s.slug), iconNode: <Icon aria-hidden="true" /> }
        })}
      />
    </div>
  )
}

/**
 * Frame of one section page: a Back link to the list on phones, a row of section tabs on desktop,
 * then the section's own content. `data-back-link` lets <ScrollReset> restore the list's scroll position.
 */
export function ProfileSectionShell({ active, profile, children }: { active: ProfileSectionSlug; profile: Profile; children: ReactNode }) {
  const current = PROFILE_SECTIONS.find((s) => s.slug === active) ?? PROFILE_SECTIONS[0]
  return (
    <section className={styles.profileSectionPage}>
      <header className={styles.profileAppBar}>
        <Link href="/account/profile" data-back-link aria-label="Back to profile" className={styles.profileBackBtn}>
          <ChevronLeftIcon className={styles.icon18} aria-hidden />
        </Link>
        <h2 className={styles.profileSectionTitle}>{current.title(profile)}</h2>
      </header>
      <div className={styles.profileSectionBody}>
        <ProfileSectionTabs active={active} profile={profile} />
        {children}
      </div>
    </section>
  )
}
