/**
 * Reads every row of a query in pages. PostgREST silently cuts a single response at `max_rows` (1000 here), and one
 * huge response is slow and fragile, so catalogue-wide reads go through this. `fetchPage` must use a stable ORDER BY.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 200
): Promise<T[]> {
  const all: T[] = []
  // shortcut: 100 pages x pageSize is the runaway guard, raise it if a catalogue ever exceeds it
  const MAX_PAGES = 100
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new Error("fetchAllPages: more than " + MAX_PAGES + " pages, refusing to return a truncated list")
    const from = page * pageSize
    const { data, error } = await fetchPage(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    const rows = data ?? []
    all.push(...rows)
    if (rows.length < pageSize) break
  }
  return all
}
