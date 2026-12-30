#!/bin/sh
# env: SUPABASE_ACCESS_TOKEN
set -e
cd "$(dirname "$0")/.."
node scripts/sync-shared.mjs
npx supabase functions deploy api worker img --project-ref cpkepzkguxgoggmurwrx --no-verify-jwt --use-api --yes
