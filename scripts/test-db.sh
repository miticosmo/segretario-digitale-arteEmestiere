#!/usr/bin/env bash
# Prova le migrazioni su un Postgres 16 temporaneo con una simulazione minima di Supabase.
# Uso: npm run test:db   (serve PostgreSQL 16 installato: initdb, pg_ctl, psql)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(pg_config --bindir 2>/dev/null || echo /usr/lib/postgresql/16/bin)}"
TMP="$(mktemp -d)"; PORT="${PGPORT_TEST:-55432}"
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
if [ "$(id -u)" = 0 ]; then chown postgres "$TMP"; fi
cleanup() { RUN "'$PGBIN/pg_ctl' -D '$TMP/data' -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
RUN "'$PGBIN/initdb' -D '$TMP/data' -U postgres -A trust >/dev/null"
RUN "'$PGBIN/pg_ctl' -D '$TMP/data' -o '-p $PORT -k $TMP' -l '$TMP/log' -w start >/dev/null"
PSQL=("$PGBIN/psql" -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X -v VERBOSITY=terse --set=client_min_messages=warning)
"${PSQL[@]}" -f "$ROOT/supabase/tests/00_supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "→ $(basename "$f")"; "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f "$ROOT/supabase/tests/10_grants_like_supabase.sql"
echo "→ migrazioni rieseguite (idempotenza della 0002)"; "${PSQL[@]}" -f "$ROOT/supabase/migrations/0002_pre_beta.sql"
"${PSQL[@]}" -f "$ROOT/supabase/tests/20_test_pre_beta.sql" 2>&1 | sed 's/^psql:.*NOTICE: */ /'
