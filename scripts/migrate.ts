import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// Para cambios de esquema se prefiere la conexión directa (sin pooler) si existe.
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
const { sql } = await import('../src/server/db/client.ts');


const dir = join(import.meta.dirname, '../src/server/db/migrations');
await sql`CREATE TABLE IF NOT EXISTS _migraciones (nombre text PRIMARY KEY, aplicada_en timestamptz NOT NULL DEFAULT now())`;
const hechas = new Set((await sql<{ nombre: string }[]>`SELECT nombre FROM _migraciones`).map((r) => r.nombre));
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (hechas.has(f)) continue;
  const contenido = readFileSync(join(dir, f), 'utf8');
  await sql.begin(async (tx) => {
    await tx.unsafe(contenido);
    await tx`INSERT INTO _migraciones (nombre) VALUES (${f})`;
  });
  console.log(`✓ migración aplicada: ${f}`);
}
console.log('Base de datos al día.');
await sql.end();
