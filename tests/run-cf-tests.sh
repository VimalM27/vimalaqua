#!/usr/bin/env bash
# Runs the Cloudflare Pages Functions test-suite against the REAL Workers runtime (wrangler pages dev / workerd).
#   Needs: Node 18+, a THROWAWAY PostgreSQL database, and:  npm install --no-save wrangler@3 pg
#   CF_TEST_DATABASE_URL=postgres://user:pass@localhost:5432/vimal_cftest CF_TEST_ALLOW_RESET=yes bash tests/run-cf-tests.sh
# WARNING: it wipes the public + auth schemas of that database. Never point it at your real Supabase database.
cd "$(dirname "$0")/.." || exit 1
: "${CF_TEST_DATABASE_URL:?set CF_TEST_DATABASE_URL to a throwaway database}"; export CF_TEST_DATABASE_URL CF_TEST_ALLOW_RESET
export NODE_TLS_REJECT_UNAUTHORIZED=0 CF_TREASURE_SECRET="test-treasure-secret-0123456789-abcdefghijklmnop"
SVC="test-service-role-key-0123456789abcdef"
pkill -f '[w]orkerd' 2>/dev/null; sleep 1
node tests/cf-prepare-db.js || exit 1
node tests/cf-mock-supabase.js 54330 >/tmp/cf-mock.log 2>&1 & MOCK=$!
npx wrangler pages dev . --port 8788 --ip 127.0.0.1 --local-protocol https --inspector-port 9230 \
  --binding SUPABASE_URL=http://127.0.0.1:54330 --binding SUPABASE_SERVICE_ROLE_KEY=$SVC --binding TREASURE_SECRET=$CF_TREASURE_SECRET >/tmp/cf-wrangler.log 2>&1 & W1=$!
if [ "${CF_ONLY_E2E:-}" != "1" ]; then sleep 8; fi
npx wrangler pages dev . --port 8789 --ip 127.0.0.1 --local-protocol https --inspector-port 9231 \
  --binding SUPABASE_URL=http://127.0.0.1:54330 --binding SUPABASE_SERVICE_ROLE_KEY=$SVC >/tmp/cf-wrangler2.log 2>&1 & W2=$!
trap 'kill $MOCK $W1 $W2 2>/dev/null; pkill -f '[w]orkerd' 2>/dev/null' EXIT
for i in $(seq 1 90); do curl -sk -o /dev/null https://127.0.0.1:8788/index.html && curl -sk -o /dev/null https://127.0.0.1:8789/index.html && break; sleep 1; done
R1=0
if [ "${CF_ONLY_E2E:-}" != "1" ]; then CF_BASE=https://127.0.0.1:8788 CF_BASE_NOSECRET=https://127.0.0.1:8789 node tests/cf.test.js; R1=$?; fi
if [ "${CF_E2E:-}" = "1" ]; then
  echo; echo "=== BROWSER (Chromium) ==="; node tests/cf-sql.js "truncate treasure_rate_limits"; CF_BASE=https://127.0.0.1:8788 python3 ${CF_E2E_SCRIPT:-tests/cf-e2e.py}; R2=$?
fi
exit $(( R1 || ${R2:-0} ))
