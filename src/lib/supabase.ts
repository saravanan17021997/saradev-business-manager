import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

// Only the public anon key is used in the browser. All access is protected
// by Row Level Security and the checked database functions.
// All SaraDev tables live in their own "saradev" schema, so the app can share
// a Supabase instance with other apps without touching their data.
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  db: { schema: 'saradev' },
  // stay signed in on this device until "Sign out" is pressed
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'saradev-auth' },
})

/** Turn Supabase/Postgres errors into short, readable messages. */
export function friendlyError(e: unknown): string {
  const msg =
    typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  if (/duplicate key/i.test(msg)) {
    if (/sales_channel_order_unique/i.test(msg)) return 'This order ID is already recorded for this channel.'
    if (/categories_name_unique/i.test(msg)) return 'A category with this name already exists.'
    if (/suppliers_name_unique/i.test(msg)) return 'A supplier with this name already exists.'
    if (/sku/i.test(msg)) return 'This SKU is already used by another product.'
    return 'This record already exists.'
  }
  if (/permission denied|row-level security/i.test(msg)) return 'You do not have permission to do this.'
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Cannot reach the server. Check your internet connection.'
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.'
  return msg
}

/** Throw Supabase errors so React Query can show them. */
export function unwrap<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw new Error(friendlyError(res.error))
  return res.data
}
