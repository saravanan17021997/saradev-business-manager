import { supabase } from './supabase'

/**
 * Supabase returns at most 1000 rows per request. This keeps asking for the
 * next page until everything is loaded, so totals are never silently cut off.
 */
export async function fetchAll<T>(
  table: string,
  build?: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
  pageSize = 1000,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += pageSize) {
    let q = supabase.from(table).select('*')
    if (build) q = build(q)
    const { data, error } = await q.range(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as T[]))
    if (!data || data.length < pageSize) break
  }
  return rows
}
