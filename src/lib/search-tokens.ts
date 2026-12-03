/**
 * Multi-word search, one rule for every search box that is not the storefront's scored product search:
 * a query matches when EVERY word is found (in any searched field), in any order. "red saree" and "saree red" both
 * find "Red Cotton Saree", and dropping a word only widens the results.
 */
const MAX_TOKENS = 6

export function searchTokens(query: string): string[] {
  const seen = new Set<string>()
  for (const part of query.toLowerCase().split(/\s+/)) {
    if (part) seen.add(part)
    if (seen.size >= MAX_TOKENS) break
  }
  return [...seen]
}

/** True when every token appears somewhere in the (already lower-cased or not) haystack. An empty token list matches. */
export function matchesAllTokens(haystack: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true
  const text = haystack.toLowerCase()
  return tokens.every((token) => text.includes(token))
}

/** PostgREST `or(...)` filter for one token across columns, e.g. `name.ilike.%red%,slug.ilike.%red%`. The token must already be sanitized. */
export function tokenOrFilter(token: string, columns: readonly string[]): string {
  return columns.map((column) => `${column}.ilike.%${token}%`).join(",")
}
