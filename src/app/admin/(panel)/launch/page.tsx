import type { Metadata } from "next"
import { LaunchView } from "@/components/admin/page-views"
import { firstParam } from "@/lib/validation/query"
import { getLaunchOverview } from "@/features/settings/launch-queries"

export const metadata: Metadata = { title: "Data & launch" }

export default async function AdminLaunchPage({ searchParams }: PageProps<"/admin/launch">) {
  const section = firstParam((await searchParams).section)
  const { counts, checklist } = await getLaunchOverview()
  return <LaunchView counts={counts} checklist={checklist} initialSection={section} />
}
