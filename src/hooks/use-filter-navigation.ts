"use client"

import { useRouter } from "next/navigation"
import { useCallback, useState, useTransition } from "react"
import { useBlockWhile } from "@/components/shared/busy-overlay"

/**
 * THE way to run a server-side filter (a filter that changes the URL and refetches data).
 * While the new results load: the whole page is blocked with the app-wide "Please wait…" loader and the
 * results area should show a <Skeletonize> placeholder (`loading` tells you when).
 *
 *   const { loading, navigate, expect } = useFilterNavigation(serverSignature)
 *   navigate(url, () => setOptimistic(next))   // buttons / dropdowns (runs in a transition)
 *   navigate(url, undefined, { quiet: true })  // search-as-you-type: skeleton only, keyboard stays free
 *   <Link href={url} onClick={() => expect(nextSignature)}>  // links outside a transition
 *   <div aria-busy={loading}>{loading ? <Skeletonize>…</Skeletonize> : results}</div>
 *
 * `serverSignature` is any string that changes whenever the server sends back a new result
 * (e.g. the applied filters joined together). A Link click stays "loading" until the server signature
 * equals the one passed to `expect`.
 */
export function useFilterNavigation(serverSignature: string) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [expected, setExpected] = useState<string | null>(null)
  const [prevSignature, setPrevSignature] = useState(serverSignature)
  if (serverSignature !== prevSignature) {
    setPrevSignature(serverSignature)
    setExpected(null)
  }
  const loading = pending || (expected !== null && expected !== serverSignature)
  // Search-as-you-type must not freeze the keyboard, so it reloads with the skeleton only (`quiet`).
  const [quiet, setQuiet] = useState(false)
  if (!loading && quiet) setQuiet(false)
  useBlockWhile(loading && !quiet)

  const navigate = useCallback(
    (url: string, optimistic?: () => void, options?: { quiet?: boolean }) => {
      if (options?.quiet) setQuiet(true)
      startTransition(() => {
        optimistic?.()
        router.push(url)
      })
    },
    [router]
  )

  return { loading, navigate, expect: setExpected }
}
