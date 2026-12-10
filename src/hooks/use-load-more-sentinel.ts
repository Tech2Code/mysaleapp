import { useEffect, useRef } from "react"

/**
 * Attach the returned ref to an element placed after a list: `onLoadMore` runs when it nears the viewport.
 * `listSize` must change after each load so the observer is re-armed (it only fires on an intersection change).
 */
export function useLoadMoreSentinel(enabled: boolean, listSize: number, onLoadMore: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(onLoadMore)
  useEffect(() => {
    latest.current = onLoadMore
  })
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) latest.current()
    }, { rootMargin: "400px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [enabled, listSize])
  return ref
}
