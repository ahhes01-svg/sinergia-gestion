import { z } from 'zod';
import { sql } from '../db/client.ts';
import { HttpError, requirePermiso, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff } from './auditoria.ts';
import { erroresPorCampo } from '../validation/comunes.ts';

/** Definición de cada catálogo administrable (lista blanca: evita SQL dinámico arbitrario). */
export const CATALOGOS = {
  programas: { titulo: 'Programas', singular: 'programa', extras: ['certificacion_id', 'duracion_id'] },
  cursos: { titulo: 'Cursos', singular: 'curso', extras: ['programa_id'] },
  ciclos: { titulo: 'Ciclos', singular: 'ciclo', extras: ['fecha_inicio'] },
  certificaciones: { titulo: 'Certificaciones', singular: 'certificación', extras: [] },
  duraciones: { titulo: 'Duraciones', singular: 'duración', extras: ['meses'] },
  modalidades: { titulo: 'Modalidades', singular: 'modalidad', extras: ['genera_cuotas'] },
  promociones: { titulo: 'Promociones', singular: 'promoción', extras: [] },
  conceptos_inversion: { titulo: 'Conceptos de inversión', singular: 'concepto', extras: [] },
  origenes_referido: { titulo: 'Orígenes de referido', singular: 'origen', extras: [] },
} as const;

export type NombreCatalogo = keyof typeof CATALOGOS;

export function esCatalogo(n: string): n is NombreCatalogo {
  return Object.hasOwn(CATALOGOS, n);
}

const base = {
  codigo: z.string().trim().toUpperCase().min(1, 'Ingresa el código.').max(30).regex(/^[A-Z0-9][A-Z0-9._-]*$/, 'El código solo admite letras, números, punto, guion y guion bajo.'),
  nombre: z.string().trim().min(1, 'Ingresa el nombre.').max(200),
  activo: z.coerce.boolean().default(true),
  orden: z.coerce.number().int().min(0).max(9999).default(0),
};
const idOpc = z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().positive().nullable());
const ESQUEMAS: Record<NombreCatalogo, z.ZodTypeAny> = {
  programas: z.object({ ...base, certificacion_id: idOpc, duracion_id: idOpc }),
  cursos: z.object({ ...base, programa_id: idOpc }),
  ciclos: z.object({ ...base, fecha_inicio: z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()) }),
  certificaciones: z.object(base),
  duraciones: z.object({ ...base, meses: z.coerce.number().int().min(1, 'Mínimo 1 mes.').max(120) }),
  modalidades: z.object({ ...base, genera_cuotas: z.coerce.boolean().default(false) }),
  promociones: z.object(base),
  conceptos_inversion: z.object(base),
  origenes_referido: z.object(base),
};

export async function listarCatalogo(nombre: NombreCatalogo, soloActivos = false) {
  const t = sql(nombre);
  switch (nombre) {
    case 'programas':
      return sql`SELECT p.*, c.nombre AS certificacion, d.nombre AS duracion FROM programas p
        LEFT JOIN certificaciones c ON c.id = p.certificacion_id LEFT JOIN duraciones d ON d.id = p.duracion_id
        ${soloActivos ? sql`WHERE p.activo` : sql``} ORDER BY p.orden, p.codigo`;
    case 'cursos':
      return sql`SELECT c.*, p.codigo AS programa FROM cursos c LEFT JOIN programas p ON p.id = c.programa_id
        ${soloActivos ? sql`WHERE c.activo` : sql``} ORDER BY c.orden, c.codigo`;
    default:
      return sql`SELECT * FROM ${t} ${soloActivos ? sql`WHERE activo` : sql``} ORDER BY orden, codigo`;
  }
}

/** Todos los catálogos activos, para el formulario de venta y los filtros. */
export async function catalogosActivos() {
  const nombres = Object.keys(CATALOGOS) as NombreCatalogo[];
  const datos = await Promise.all(nombres.map((n) => listarCatalogo(n, true)));
  return Object.fromEntries(nombres.map((n, i) => [n, datos[i]])) as unknown as Record<NombreCatalogo, any[]>;
}

export async function guardarCatalogo(nombre: NombreCatalogo, id: number | null, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requirePermiso(u, 'catalogos.gestionar');
  const r = ESQUEMAS[nombre].safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  const v = r.data as Record<string, unknown>;
  const cols = ['codigo', 'nombre', 'activo', 'orden', ...CATALOGOS[nombre].extras];
  const fila = Object.fromEntries(cols.map((c) => [c, v[c] ?? null]));
  const [dup] = await sql`SELECT id FROM ${sql(nombre)} WHERE codigo = ${fila.codigo as string} AND id <> ${id ?? 0}`;
  if (dup) throw new HttpError(409, 'Ya existe un registro con ese código.', { codigo: 'Código duplicado.' });
  if (id) {
    const [antes] = await sql`SELECT * FROM ${sql(nombre)} WHERE id = ${id}`;
    if (!antes) throw new HttpError(404, 'Registro no encontrado.');
    const [row] = await sql`UPDATE ${sql(nombre)} SET ${sql(fila as any, cols)} WHERE id = ${id} RETURNING *`;
    await auditar({ usuarioId: u.id, accion: 'editar', entidad: nombre, entidadId: id, cambios: diff(antes, row), ip });
    return row;
  }
  const [row] = await sql`INSERT INTO ${sql(nombre)} ${sql(fila as any, cols)} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'crear', entidad: nombre, entidadId: row.id, cambios: fila, ip });
  return row;
}
