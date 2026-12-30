// The edge runtime bundles only supabase/functions, so the shared modules are copied there.
import { copyFileSync } from 'node:fs'
for (const f of ['mailhtml.js', 'schedule.js', 'text.js', 'crop.js']) copyFileSync(`shared/${f}`, `supabase/functions/_shared/${f}`)
