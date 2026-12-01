import type { Metadata } from "next"
import { SettingsView } from "@/components/admin/page-views"
import { requireAdmin } from "@/features/auth/guards"
import { getEmailSettings } from "@/features/email/queries"
import { listConfiguredGateways } from "@/features/orders/payment-gateway"
import { firstParam } from "@/lib/validation/query"
import { getStoreSettings, listPromoCodes } from "@/features/settings/queries"

export const metadata: Metadata = { title: "Settings" }

export default async function AdminSettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  const section = firstParam((await searchParams).section)
  const [adminUser, settings, promoCodes, emailSettings] = await Promise.all([
    requireAdmin(),
    getStoreSettings(),
    listPromoCodes(),
    getEmailSettings(),
  ])
  const configuredGateways = listConfiguredGateways()
  return (
    <SettingsView
      settings={settings}
      promoCodes={promoCodes}
      configuredGateways={configuredGateways}
      emailSettings={emailSettings}
      adminEmail={adminUser.email}
      initialSection={section}
    />
  )
}
