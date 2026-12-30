#!/usr/bin/env python3
"""Run SQL files (or -c "query") on the smmhub project. Token: env SUPABASE_ACCESS_TOKEN."""
import json, os, sys, urllib.request, urllib.error
def run(q):
    r = urllib.request.Request('https://api.supabase.com/v1/projects/cpkepzkguxgoggmurwrx/database/query', json.dumps({'query': q}).encode(),
        {'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], 'Content-Type': 'application/json', 'User-Agent': 'curl/8'})
    try: return json.load(urllib.request.urlopen(r, timeout=100))
    except urllib.error.HTTPError as e: sys.exit(f'SQL error: {e.read().decode()}')
if __name__ == '__main__':
    a = sys.argv[1:]
    for q in ([a[1]] if a[0] == '-c' else [open(f).read() for f in a]): print(json.dumps(run(q), ensure_ascii=False, indent=1))
