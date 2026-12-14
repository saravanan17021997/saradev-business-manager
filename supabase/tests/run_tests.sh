#!/usr/bin/env bash
# Runs all migrations + tests on a throwaway local Postgres database.
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres ./supabase/tests/run_tests.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=saradev_test
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/00_supabase_stub.sql
for f in migrations/*.sql; do
  echo "applying $f"
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/01_stock_and_security_tests.sql
