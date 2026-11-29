#!/usr/bin/env bash
# Ejecuta las pruebas sobre una base de datos aislada (TEST_DATABASE_URL), que se reinicia por completo.
set -euo pipefail
: "${TEST_DATABASE_URL:?Define TEST_DATABASE_URL apuntando a una base de datos de pruebas (se borrará)}"
export DATABASE_URL="$TEST_DATABASE_URL" ADMIN_PASSWORD="Prueba2026"
node --experimental-strip-types -e "
  const { sql } = await import('./src/server/db/client.ts');
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await sql.end();"
node --experimental-strip-types scripts/migrate.ts >/dev/null
node --experimental-strip-types scripts/seed.ts >/dev/null
node --experimental-strip-types --test tests/*.test.ts
