export type SearchParamUpdates = Record<string, string | null>

/** Merges updates into a query string; `null` removes the key. */
export function mergeSearchParams(search: string, updates: SearchParamUpdates): string {
  const params = new URLSearchParams(search)
  Object.entries(updates).forEach(([key, value]) => {
    if (value === null) params.delete(key)
    else params.set(key, value)
  })
  return params.toString()
}
