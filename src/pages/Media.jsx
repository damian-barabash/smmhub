import { useApp, useSettings } from '../lib/app.jsx'
import { api } from '../lib/supabase.js'
import { useData } from '../lib/data.js'
import { sb } from '../lib/supabase.js'
import { ago } from '../lib/format.js'
import { Act } from '../components/ui.jsx'
import { Library } from '../components/Library.jsx'

export default function Media() {
  const { isAdmin, attempt } = useApp(), { map, reload } = useSettings(), st = map?.media?.drive_status ?? map?.drive_status
  useData('drive-tick', async () => { reload(); return { data: 1 } }, ['jobs'])
  const wait = useData('media-wait', async () => { const { count, error } = await sb.from('media_assets').select('id', { count: 'exact', head: true }).is('quality', null).eq('hidden', false); return { data: count ?? 0, error } }, ['media_assets']).data
  return <><div className="head"><h1>Zdjęcia i wideo</h1>{isAdmin && <Act icon="drive" onClick={() => attempt(() => api('drive.sync'), 'Synchronizacja ruszyła.')}>Synchronizuj Dysk</Act>}</div>
    <p className="mute">{st?.running ? `Trwa synchronizacja, znaleziono ${st.found}.` : st?.error ? `Dysk: ${st.error}` : st?.at ? `Dysk zsynchronizowany ${ago(st.at)}, ${st.found} plików.` : 'Dysk Google nie jest jeszcze podłączony.'}{wait > 0 && ` Na opis AI czeka ${wait}.`}</p><Library /></>
}
