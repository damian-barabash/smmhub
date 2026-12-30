import { createClient } from '@supabase/supabase-js'
// Publishable key: public by design, access is decided by RLS.
const URL_ = 'https://cpkepzkguxgoggmurwrx.supabase.co', KEY = 'sb_publishable_QWmNvbQ4W2fGq5eUJNVmjQ_tAIsMA2s'
export const sb = createClient(URL_, KEY, { auth: { storageKey: 'smmhub' } })
export const emailOf = (username) => `${username.trim().toLowerCase()}@users.smmhub.local`

/** Call the edge API. Always throws an Error with a text that can be shown to the user. */
export async function api(action, params = {}) {
  const { data: { session } } = await sb.auth.getSession()
  let r
  try {
    r = await fetch(`${URL_}/functions/v1/api`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${session?.access_token ?? ''}` }, body: JSON.stringify({ action, ...params }) })
  } catch { throw new Error('Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.') }
  const d = await r.json().catch(() => ({}))
  if (d.error || !r.ok) throw new Error(d.error || (r.status === 546 || r.status === 504 ? 'To trwało zbyt długo. Spróbuj ponownie.' : `Błąd serwera (${r.status}).`))
  return d.data
}
/** Unwrap a PostgREST answer. */
export async function run(q) {
  const { data, error } = await q
  if (error) throw new Error(error.code === '42501' ? 'Nie masz uprawnień do tej zmiany.' : /fetch/i.test(error.message) ? 'Brak połączenia z serwerem.' : error.message)
  return data
}
