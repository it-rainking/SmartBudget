#!/usr/bin/env bash
# Build con backend Supabase finto, avvio, controllo layout mobile, arresto.
set -euo pipefail
cd "$(dirname "$0")/../.."
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=fake
DIST=.next-mobile-check
# next build aggiunge la cartella di build a tsconfig.json: copia e ripristino
cp tsconfig.json "$DIST.tsconfig.bak"
NEXT_DIST_DIR=$DIST ./node_modules/.bin/next build >/dev/null || { mv "$DIST.tsconfig.bak" tsconfig.json; exit 1; }
mv "$DIST.tsconfig.bak" tsconfig.json
node scripts/mobile-check/fake-supabase.mjs & FAKE=$!
NEXT_DIST_DIR=$DIST ./node_modules/.bin/next start -p 3100 >/dev/null & APP=$!
trap 'kill $FAKE $APP 2>/dev/null || true' EXIT
for _ in $(seq 30); do curl -sf -o /dev/null http://localhost:3100/login && break; sleep 1; done
APP_URL=http://localhost:3100 node scripts/mobile-check/check-overflow.mjs
