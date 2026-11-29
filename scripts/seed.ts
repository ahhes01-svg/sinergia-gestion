/**
 * Semilla inicial: catálogos base, promotora de referencia y usuarios iniciales.
 * Es idempotente (ON CONFLICT DO NOTHING). Las contraseñas iniciales se leen de variables de entorno.
 */
import { hashPassword } from '../src/server/auth/password.ts';
// Para cambios de esquema se prefiere la conexión directa (sin pooler) si existe.
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
const { sql } = await import('../src/server/db/client.ts');


const cat = async (tabla: string, filas: Record<string, unknown>[]) => {
  for (const f of filas) await sql`INSERT INTO ${sql(tabla)} ${sql(f as any)} ON CONFLICT (codigo) DO NOTHING`;
};
const idDe = async (tabla: string, codigo: string) => (await sql`SELECT id FROM ${sql(tabla)} WHERE codigo = ${codigo}`)[0]?.id;

await cat('certificaciones', [
  { codigo: 'UNSLG', nombre: 'Universidad Nacional San Luis Gonzaga', orden: 1 },
]);
await cat('duraciones', [
  { codigo: '3M', nombre: '3 MESES', meses: 3, orden: 1 },
  { codigo: '6M', nombre: '6 MESES', meses: 6, orden: 2 },
  { codigo: '12M', nombre: '12 MESES', meses: 12, orden: 3 },
]);
await cat('modalidades', [
  { codigo: 'FINANCIADO', nombre: 'FINANCIADO', genera_cuotas: true, orden: 1 },
  { codigo: 'CONTADO', nombre: 'CONTADO', genera_cuotas: false, orden: 2 },
]);
await cat('conceptos_inversion', [
  { codigo: 'MATRICULA', nombre: 'MATRÍCULA', orden: 1 },
  { codigo: 'MENSUALIDAD', nombre: 'MENSUALIDAD', orden: 2 },
  { codigo: 'INSCRIPCION', nombre: 'INSCRIPCIÓN', orden: 3 },
]);
await cat('promociones', [
  { codigo: 'PROF_REGULAR', nombre: 'PROFESIONAL REGULAR', orden: 1 },
]);
await cat('origenes_referido', [
  { codigo: 'COMMUNITY', nombre: 'COMMUNITY MANAGER', orden: 1 },
  { codigo: 'REFERIDO', nombre: 'REFERIDO DE ALUMNO', orden: 2 },
  { codigo: 'FACEBOOK', nombre: 'FACEBOOK', orden: 3 },
  { codigo: 'WHATSAPP', nombre: 'WHATSAPP', orden: 4 },
]);
await cat('ciclos', [{ codigo: 'CIC-80', nombre: 'Ciclo 80', orden: 80 }]);
await cat('programas', [{
  codigo: 'SA.OBS2', nombre: 'Programa de Especialización en Obstetricia', orden: 1,
  certificacion_id: await idDe('certificaciones', 'UNSLG'), duracion_id: await idDe('duraciones', '6M'),
}]);
const prog = await idDe('programas', 'SA.OBS2');
await cat('cursos', [
  { codigo: 'CURSO7', nombre: 'Curso 7', programa_id: prog, orden: 7 },
  { codigo: 'CURSO19', nombre: 'Curso 19', programa_id: prog, orden: 19 },
]);

await sql`INSERT INTO promotores (codigo, nombres, apellidos, dni, estado)
  VALUES ('PRO-001', 'CELOMIT', 'HUAMAN', '76687963', 'activo') ON CONFLICT (dni) DO NOTHING`;

// Numeración: la siguiente venta toma el número configurado (por defecto continúa desde la 93 del registro físico).
const [{ n }] = await sql`SELECT count(*)::int AS n FROM ventas`;
if (n === 0) {
  const inicio = Number(process.env.VENTA_NUMERO_INICIAL ?? 93);
  await sql`SELECT setval('ventas_numero_seq', ${inicio}, false)`;
}

const usuarios = [
  { usuario: 'admin', correo: process.env.ADMIN_EMAIL ?? 'admin@sinergia.edu.pe', nombre: 'Administrador', rol: 'admin', env: 'ADMIN_PASSWORD' },
];
for (const u of usuarios) {
  const pw = process.env[u.env];
  if (!pw) { console.log(`· ${u.usuario}: define ${u.env} para crearlo.`); continue; }
  const { env, ...fila } = u;
  await sql`INSERT INTO usuarios ${sql({ ...fila, password_hash: await hashPassword(pw) })} ON CONFLICT (usuario) DO NOTHING`;
  console.log(`✓ usuario ${u.usuario}`);
}
console.log('Semilla aplicada.');
await sql.end();
