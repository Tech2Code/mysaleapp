/**
 * "Send only what changed": returns the entries of `payload` whose value differs from the stored `row`.
 * Server actions use it so an edit form writes just the touched columns instead of re-saving every field.
 * A column the row doesn't have (undefined, e.g. migration not applied) counts as changed.
 */
function canonical(value: unknown): string {
  if (value === undefined) return "\u0000undefined"
  if (value === null) return "null"
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(",")}}`
  }
  // numeric columns can come back as 12 or "12.00"; compare numerically when both sides are numeric
  if (typeof value === "number") return `n:${value}`
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return `n:${Number(value)}`
  return `s:${String(value)}`
}

export function changedColumns<T extends Record<string, unknown>>(
  payload: T,
  row: Record<string, unknown> | null | undefined
): Partial<T> {
  if (!row) return payload
  const out: Partial<T> = {}
  for (const key of Object.keys(payload) as (keyof T & string)[]) {
    if (canonical(payload[key]) !== canonical(row[key])) out[key] = payload[key]
  }
  return out
}
