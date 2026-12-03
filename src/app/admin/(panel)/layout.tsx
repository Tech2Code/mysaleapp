import { cookies } from "next/headers"
import { Suspense, type ReactNode } from "react"
import { AdminAccountMenu } from "@/components/admin/admin-account-menu"
import { AdminLockShield, AdminPinGate } from "@/components/admin/admin-pin-gate"
import styles from "@/components/admin/admin-core.module.css"
import { AdminMobileBottomNav, AdminSidebar, AdminTopbar } from "@/components/admin/admin-sidebar"
import { Skeletonize } from "@/components/shared/skeletonize"
import { getAdminPinStatus, getCurrentUser, isAdminPinLocked, isAdminUser, requireAdmin } from "@/features/auth/guards"
import { placeholderAdminAccount } from "@/features/auth/placeholders"
import { OrdersBadge } from "@/components/admin/orders-badge"
import { cleanMetaName, safeAvatarUrl } from "@/lib/supabase/config"
import { getServerSupabase } from "@/lib/supabase/server"

/**
 * Server-side gate (redirects non-admins). It renders nothing and sits NEXT to the page instead of wrapping it:
 * wrapping made the layout show its own fallback first and the page's loading.tsx only afterwards (two different
 * frames). Every admin query and action also calls requireAdmin() itself.
 */
async function AdminGate() {
  await requireAdmin({ allowWhenPinLocked: true })
  return null
}

/** Avatar + email of the signed-in admin, top right. */
async function AccountSlot() {
  const [user, admin] = await Promise.all([getCurrentUser(), isAdminUser()])
  if (!user || !admin) return null
  const supabase = await getServerSupabase()
  const [{ data: profile }, pinStatus] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, avatar_url")
      .eq("id", user.id)
      .maybeSingle<{ full_name: string | null; avatar_url: string | null }>(),
    getAdminPinStatus(),
  ])
  const meta = user.user_metadata as { full_name?: string; name?: string; avatar_url?: string }
  const lastSignIn = user.last_sign_in_at
    ? new Date(user.last_sign_in_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : null
  return (
    <AdminAccountMenu
      account={{
        name: cleanMetaName(profile?.full_name) ?? cleanMetaName(meta.full_name) ?? cleanMetaName(meta.name) ?? user.email?.split("@")[0] ?? "Admin",
        email: user.email ?? "",
        avatarUrl: safeAvatarUrl(profile?.avatar_url) ?? safeAvatarUrl(meta.avatar_url),
        lastSignIn,
        lastSignInAt: user.last_sign_in_at ?? null,
        pinStatus,
      }}
    />
  )
}

/**
 * The PIN lock screen. It sits at the top of the layout (not in the top bar) so its blur covers the whole viewport
 * and it no longer waits for the account menu's profile query.
 */
async function PinGateSlot() {
  const [user, admin] = await Promise.all([getCurrentUser(), isAdminUser()])
  if (!user || !admin) return null
  const pinStatus = await getAdminPinStatus()
  return <AdminPinGate email={user.email ?? ""} lastSignInAt={user.last_sign_in_at ?? null} pinStatus={pinStatus} />
}

/**
 * A manual lock is visible in the request cookie without any network call, so the page is blurred in the very first
 * paint while the real gate (which needs the signed-in user and the PIN state) is still loading.
 */
async function LockShieldSlot() {
  const raw = (await cookies()).get("kk_admin_pin_at")?.value
  return raw?.startsWith("locked.") ? <AdminLockShield /> : null
}

/** "New orders" count on the Orders menu item (new = pending and not opened yet). It lives on the client: it needs this browser's seen list. */
async function InitialOrdersBadge() {
  const [user, admin, pinLocked] = await Promise.all([getCurrentUser(), isAdminUser(), isAdminPinLocked()])
  if (!user || !admin || pinLocked) return null
  return <OrdersBadge />
}

export default function AdminPanelLayout({ children }: { children: ReactNode }) {
  const badge = (
    <Suspense fallback={null}>
      <InitialOrdersBadge />
    </Suspense>
  )

  return (
    <div className={styles.adminPanelLayout}>
      <a href="#admin-main" className={styles.skipLink}>
        Skip to content
      </a>
      <AdminSidebar ordersBadge={badge} />
      <div className={styles.adminPanelMainCol}>
        <AdminTopbar
          ordersBadge={badge}
          account={
            <Suspense
              fallback={
                <Skeletonize>
                  <AdminAccountMenu account={placeholderAdminAccount()} />
                </Skeletonize>
              }
            >
              <AccountSlot />
            </Suspense>
          }
        />
        <main id="admin-main" data-slot="admin-main" className={styles.adminMainContent}>
          {children}
          <Suspense fallback={null}>
            <AdminGate />
          </Suspense>
        </main>
      </div>
      <AdminMobileBottomNav ordersBadge={badge} />
      <Suspense fallback={null}>
        <LockShieldSlot />
      </Suspense>
      <Suspense fallback={null}>
        <PinGateSlot />
      </Suspense>
    </div>
  )
}
