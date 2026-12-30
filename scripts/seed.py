#!/usr/bin/env python3
"""First fill of the smmhub database. Safe to run again: existing rows are kept or updated by key.
env: SUPABASE_ACCESS_TOKEN, ADMIN_PASSWORD (first run), DEEPSEEK_KEY (first run), MATERIALS (folder with the strategy package)"""
import json, os, re, secrets, subprocess, urllib.request, xml.etree.ElementTree as E, zipfile
from sql import run
REF = 'cpkepzkguxgoggmurwrx'; TOKEN = os.environ['SUPABASE_ACCESS_TOKEN']; SRC = os.environ['MATERIALS']
def q(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return str(v)
    if isinstance(v, list): return 'array[' + ','.join(q(x) for x in v) + ']::text[]'
    return "'" + str(v).replace('\x00', '').replace("'", "''") + "'"
def insert(table, rows, tail=''):
    if not rows: return []
    k = list(rows[0]); return run(f"insert into public.{table} ({','.join(k)}) values " + ','.join('(' + ','.join(q(r[c]) for c in k) + ')' for r in rows) + ' ' + tail)
def api(method, url, body=None, key=None):
    h = {'Authorization': 'Bearer ' + (key or TOKEN), 'Content-Type': 'application/json', 'User-Agent': 'curl/8'}
    if key: h['apikey'] = key
    return json.load(urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, h, method=method)))

# --- accounts and secrets
api('PATCH', f'https://api.supabase.com/v1/projects/{REF}/config/auth', {'disable_signup': True, 'site_url': 'https://smmhub.fastline.pl', 'password_min_length': 8})
if os.environ.get('ADMIN_PASSWORD') and not run("select 1 from public.profiles where username='Admin'"):
    svc = next(k['api_key'] for k in api('GET', f'https://api.supabase.com/v1/projects/{REF}/api-keys?reveal=true') if k['name'] == 'service_role')
    u = api('POST', f'https://{REF}.supabase.co/auth/v1/admin/users', {'email': 'admin@users.smmhub.local', 'password': os.environ['ADMIN_PASSWORD'], 'email_confirm': True}, svc)
    insert('profiles', [{'id': u['id'], 'username': 'Admin', 'display_name': 'Admin', 'role': 'admin'}]); print('admin created')
sec = [{'key': 'WORKER_KEY', 'value': secrets.token_urlsafe(32)}]
if os.environ.get('DEEPSEEK_KEY'): sec.append({'key': 'DEEPSEEK_KEY', 'value': os.environ['DEEPSEEK_KEY']})
for x in sec: run(f"select public.secret_set({q(x['key'])},{q(x['value'])}) where public.secret_get({q(x['key'])}) is null")

# --- brands, settings, lines
B = [('fra', 'Fastline Racing Academy', 'The art of driving.', 'https://fastlineracingacademy.pl', 'https://fastlineracingacademy.pl/llms.txt', '#E5342B'),
     ('hott', 'Heels on the Track', 'Elegance at full speed.', 'https://heelsonthetrack.pl', '', '#D9679F'),
     ('fpc', 'Fastline Paddock Club', 'The Inner Circle of Driving.', '', '', '#B99B5F'),
     ('fiq', 'Fastline InfinitiQ', 'Data driven. Mind created. Unique executed.', 'https://fastlineinfinitiq.pl', '', '#9CCB2B'),
     ('gwg', 'Greywolf Group', 'Driven by instinct. Powered by intelligence.', 'https://greywolfgroup.pl', '', '#8D97A5')]
insert('brands', [dict(zip(('id', 'name', 'tagline', 'site_url', 'offer_url', 'color', 'position'), (*b, i))) for i, b in enumerate(B)], 'on conflict (id) do nothing')
S = {'ai': {'provider': 'deepseek'},
     'schedule': {'posts_per_week': 3, 'mailings_per_week': 3},
     'rules': {'banned': ['The art of driving fast.', 'Opanuj maszynę', 'Find your limit', 'Drive faster', 'czysta adrenalina', 'przygoda życia', 'szkolenie z Mistrzem Polski']},
     'media': {'describe_per_day': 300, 'folders': [
        {'id': '12r3829XjTJApczp4Bp6lEBJqhBJPET-9', 'name': 'Foto treningi FRA all'}, {'id': '1K0maiho_qBubCAfSnoR-JxtEwhHpsKMq', 'name': 'LAPLAND ZDJECIA WYBRANE'},
        {'id': '1ZFgCnTkniUrqLXMV4nhjGg4fgtSzDSLu', 'name': 'Materiały Wiktor - Video Foto Dron'}, {'id': '1J306rLzM4_UFvX5pxf_WSeVFm3vkHazG', 'name': 'Foto/Video'},
        {'id': '1Io45unuzHM0uYfXUmaulA79-3hSNGFwS', 'name': 'SOCIAL MEDIA - GRAFIKI'}]}}
run("insert into public.settings (key,value) values " + ','.join(f"({q(k)},{q(json.dumps(v, ensure_ascii=False))}::jsonb)" for k, v in S.items()) + ' on conflict (key) do nothing')
IG = ['instagram', 'facebook']
L = [('Organizacja szkoleń', 'post', 'Terminy, zapisy, harmonogram na torach', IG, 2, 9, 1, '#E5342B'), ('Korzenie wyścigowe', 'post', 'Dziedzictwo motorsportu, historia marki, flota z legendą', IG, 3, 5, 1, '#C08A3E'),
     ('Racing Vibes', 'post', 'Doświadczenie wyścigowe Mariusza Miękosia, kulisy z parku maszyn', IG, 5, 6, 1, '#E0703A'), ('Teoria jazdy sportowej', 'post', 'Wiedza z programu Driver 2 Racer', IG + ['tiktok'], 1, 7, 1, '#4F8FD9'),
     ('RTM & Events', 'post', 'Wydarzenia bieżące, wyścigi, przewodnik po torach, relacje z dni szkoleniowych', IG, 6, 5, 1, '#3FA796'), ('Testy samochodów', 'post', 'Auta sportowe na torze, parametry i wrażenia', ['instagram', 'tiktok'], 4, 6, 2, '#8D97A5'),
     ('B2B & Eventy firmowe', 'post', 'Eventy firmowe, incentive, prezenty firmowe', ['linkedin'], 2, 4, 1, '#5B7BB8'), ('Fastline Performance Lab i Fastline Racing Club', 'post', 'Platforma w praktyce, postęp uczestników, klub', IG, 4, 7, 1, '#7E49B3'),
     ('Mailing 1: Kalendarz szkoleń', 'mailing', 'Otwarte terminy', ['mailing'], 2, 6, 1, '#CFCFCF'), ('Mailing 2: Oferty specjalne i wyjazdy', 'mailing', 'Najbliższy termin, wyprawy, programy; wysyłka do segmentów', ['mailing'], 4, 6, 1, '#CFCFCF'),
     ('Mailing 3: Wiedza, klub i okazje', 'mailing', 'Wiedza, Fastline Performance Lab, Fastline Racing Club, vouchery', ['mailing'], 7, 6, 1, '#CFCFCF')]
if not run("select 1 from public.content_lines limit 1"):
    insert('content_lines', [{'brand_id': 'fra', 'name': n, 'kind': k, 'description': d, 'channels': c, 'weekday': w, 'weight': wt, 'every_weeks': ev, 'color': col, 'time_of_day': '18:00' if k == 'post' else '10:00', 'position': i} for i, (n, k, d, c, w, wt, ev, col) in enumerate(L)])
if not run("select 1 from public.templates limit 1"):
    here = os.path.dirname(os.path.abspath(__file__))
    insert('templates', [{'brand_id': 'fra', 'name': 'Sport Driving Experience', 'description': 'Szablon produktowy: baner, powody, szczegóły terminu, wezwanie do działania, inne propozycje.', 'html': open(here + '/../supabase/seed/template-sde.html').read(), 'is_default': True}])

# --- knowledge
def text(f):
    if f.endswith('.docx'): return subprocess.run(['textutil', '-convert', 'txt', '-stdout', f], capture_output=True, text=True).stdout
    if f.endswith('.pdf'): return subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True, text=True).stdout
    return open(f, errors='replace').read()
ALWAYS = {'00 Aktualne ustalenia': ('rules', 1), '01 Linie contentowe': ('rules', 2), '00 Instrukcja asystenta': ('rules', 3), 'Strategia_Komunikacji_FRA_v3': ('strategy', 10),
          'FRA_Strategia_Komunikacji_HOTT_v2': ('strategy', 10), 'Fastline Paddock Club - STRATEGIA': ('strategy', 10), 'Zasady_komunikacji_FPC': ('rules', 2), 'Strategia_komunikacji_FQ': ('strategy', 10),
          '00 Mapa marek': ('strategy', 10), 'Meta_Andromeda_rulebook': None, 'Zasady_wysylki_mailingow_uzupelnienie': None}
docs = []
for root, _, files in os.walk(SRC):
    for n in sorted(files):
        rel = os.path.relpath(os.path.join(root, n), SRC)
        if not n.endswith(('.docx', '.pdf', '.txt')) or rel.startswith('00_START' ) and 'emaile' not in rel or 'README' in n: continue
        c = re.sub(r'[ \t]+\n', '\n', re.sub(r'[ \t]{3,}', '  ', text(os.path.join(root, n)))).replace('\u2028', '\n').strip()
        if not c: print('empty:', rel); continue
        a = next((v for k, v in ALWAYS.items() if k in n and v), None)
        arch = rel.startswith('03_'); 
        brand = 'hott' if 'HOTT' in n else 'fpc' if 'Paddock' in rel or 'FPC' in n else 'fiq' if 'InfinitiQ' in rel else 'gwg' if '01 Greywolf' in rel else 'fra' if 'FRA' in rel or 'Racing Academy' in rel else None
        internal = 'konkurencji' in n
        kind = 'archive' if arch else a[0] if a else 'plan' if 'Plany komunikacji' in rel else 'strategy' if rel.startswith('01_') else 'reference'
        docs.append({'brand_id': brand, 'title': re.sub(r'\.(md\.)?(docx|pdf|txt)$', '', n).replace('_', ' '), 'kind': kind, 'priority': 90 if arch else a[1] if a else 30 if rel.startswith('01_') else 50,
                     'use_in_ai': not arch and not internal and '00_START' not in rel, 'always_include': bool(a) and not arch, 'content': c, 'source': 'paczka 30.12.2026/' + rel})
for i in range(0, len(docs), 8): insert('knowledge_docs', docs[i:i+8], 'on conflict (source) do nothing')
print('docs', len(docs))

# --- January plan prepared by the team
N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
if not run("select 1 from public.plans where month='2027-01-01' limit 1"):
    z = zipfile.ZipFile(next(os.path.join(r, f) for r, _, fs in os.walk(SRC) for f in fs if f == 'FRA_Plan_Komunikacji_Styczen_2027.xlsx'))
    ss = [''.join(t.text or '' for t in s.iter(N + 't')) for s in E.fromstring(z.read('xl/sharedStrings.xml')).findall(N + 'si')] if 'xl/sharedStrings.xml' in z.namelist() else []
    rows = []
    for r in E.fromstring(z.read('xl/worksheets/sheet2.xml')).iter(N + 'row'):
        d = {}
        for c in r.findall(N + 'c'):
            v = c.find(N + 'v'); inline = ''.join(t.text or '' for t in c.iter(N + 't'))
            d[re.match('[A-Z]+', c.get('r')).group()] = ss[int(v.text)] if v is not None and c.get('t') == 's' else v.text if v is not None else inline
        rows.append(d)
    lines = {x['name']: x for x in run("select id,name,time_of_day from public.content_lines where brand_id='fra'")}
    tpl = run("select id from public.templates where is_default limit 1")[0]['id']
    plan = run("insert into public.plans (brand_id,month,posts_per_week,mailings_per_week,status,theme,wishes) values ('fra','2027-01-01',7,3,'ready','Start sezonu 2027','Plan zespołu z arkusza FRA_Plan_Komunikacji_Styczen_2027') returning id")[0]['id']
    media, items, blogs = {}, [], 0
    for r in rows[1:]:
        if not re.match(r'\d\d\.\d\d\.\d{4}$', r.get('C', '')): continue
        ch, fmt, line = r.get('E', ''), r.get('G', '').lower(), r.get('F', '')
        if 'blog' in ch.lower() or line.lower().startswith('blog'): blogs += 1; continue
        mail = ch.lower().startswith('mailing')
        ids = re.findall(r'([^;:\n]+?)\s*(?:\(([^)]*)\))?\s*https://drive\.google\.com/file/d/([\w-]+)', r.get('K', ''))
        for nm, ds, i in ids: media[i] = (nm.strip(), ds.strip())
        ln = next((v for k, v in lines.items() if k == line or k == re.sub(r'^Linia \d: ', '', line)), None)
        d, m, y = r['C'].split('.'); copy = r.get('N', '')
        sub = re.search(r'TEMAT:\s*(.+)', copy); pre = re.search(r'PREHEADER:\s*(.+)', copy)
        chans = ['mailing'] if mail else [k for k in ('instagram', 'facebook', 'linkedin', 'tiktok') if k in ch.lower()]
        notes = sorted(set(re.findall(r'[^.\n;]*DO (?:POTWIERDZENIA|ZNALEZIENIA|ZROBIENIA)[^.\n;]*', ' \n'.join([r.get('I', ''), r.get('K', ''), copy]))))
        items.append({'brand_id': 'fra', 'plan_id': plan, 'line_id': ln and ln['id'], 'kind': 'mailing' if mail else 'post', 'status': 'review', 'at': f"{y}-{m}-{d} {(ln or {}).get('time_of_day') or ('10:00' if mail else '18:00')}", 'channels': chans,
            'format': 'newsletter' if mail else 'reel' if 'reel' in fmt or 'wideo' in fmt else 'carousel' if 'karuzela' in fmt else 'story' if fmt.startswith('stor') else 'post', 'title': r.get('H', ''), 'brief': r.get('I', ''), 'cta': r.get('L', ''),
            'copy': re.split(r'TREŚĆ:\s*', copy, maxsplit=1)[-1] if mail else copy, 'visual_brief': r.get('K', ''), 'subject': sub.group(1).strip() if sub else '', 'preheader': pre.group(1).strip() if pre else '', 'confirm_notes': [x.strip() for x in notes], 'template_id': tpl if mail else None, 'drive': [i for *_, i in ids]})
    insert('media_assets', [{'brand_id': 'fra', 'source': 'drive', 'kind': 'video' if re.search(r'\.(mov|mp4)$', n, re.I) else 'image', 'drive_id': i, 'name': n, 'description': d or n, 'folder': 'Plan styczeń 2027'} for i, (n, d) in media.items()], 'on conflict (drive_id) do nothing')
    cols = [k for k in items[0] if k not in ('at', 'drive')]
    run(f"insert into public.items ({','.join(cols)}, scheduled_at, media_options) values " + ','.join('(' + ','.join(('(' + q(i[c]) + ')::uuid') if c.endswith('_id') and c != 'brand_id' else q(i[c]) for c in cols) + f", {q(i['at'])}::timestamp at time zone 'Europe/Warsaw', array(select id from public.media_assets where drive_id = any({q(i['drive'])})))" for i in items))
    print('january items', len(items), 'media', len(media), 'blog rows skipped', blogs)
