import { z } from 'zod';
import { sql } from '../db/client.ts';
import { HttpError, alcancePromotor, requirePermiso, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff } from './auditoria.ts';
import { dni, celular, correo, opcional, erroresPorCampo } from '../validation/comunes.ts';

export const promotorSchema = z.object({
  codigo: z.string().trim().toUpperCase().min(1, 'Ingresa el código de promotor.').max(20).regex(/^[A-Z0-9-]+$/, 'Solo letras, números y guiones.'),
  nombres: z.string().trim().min(1, 'Ingresa los nombres.').max(120).transform((s) => s.toUpperCase()),
  apellidos: z.string().trim().min(1, 'Ingresa los apellidos.').max(120).transform((s) => s.toUpperCase()),
  dni,
  celular: opcional(celular),
  correo: opcional(correo),
  estado: z.enum(['activo', 'inactivo']).default('activo'),
});

const ESTADOS_VALIDOS = sql`v.estado NOT IN ('anulada', 'borrador')`;

/** Lista de promotores con métricas comerciales en el rango indicado. */
export async function listarPromotores(f: { desde?: string; hasta?: string; q?: string; estado?: string }, u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const rango = sql`${f.desde ? sql`AND v.fecha_registro >= ${f.desde}::date` : sql``} ${f.hasta ? sql`AND v.fecha_registro < ${f.hasta}::date + 1` : sql``}`;
  return sql`
    SELECT p.*,
      count(v.id) FILTER (WHERE ${ESTADOS_VALIDOS})::int AS ventas,
      count(v.id) FILTER (WHERE v.estado = 'validada')::int AS validadas,
      coalesce(sum(v.monto_total) FILTER (WHERE ${ESTADOS_VALIDOS}), 0)::numeric AS monto_generado,
      coalesce((SELECT sum(pg.monto) FROM pagos pg JOIN ventas v2 ON v2.id = pg.venta_id
        WHERE v2.promotor_id = p.id AND pg.estado = 'pagado' AND v2.estado <> 'anulada'
        ${f.desde ? sql`AND pg.fecha_deposito >= ${f.desde}::date` : sql``} ${f.hasta ? sql`AND pg.fecha_deposito <= ${f.hasta}::date` : sql``}), 0)::numeric AS cobrado,
      max(v.fecha_registro) AS ultima_venta,
      (SELECT u.usuario FROM usuarios u WHERE u.promotor_id = p.id ORDER BY u.id LIMIT 1) AS usuario
    FROM promotores p
    LEFT JOIN ventas v ON v.promotor_id = p.id ${rango}
    WHERE TRUE
      ${prom ? sql`AND p.id = ${prom}` : sql``}
      ${f.estado === 'activo' || f.estado === 'inactivo' ? sql`AND p.estado = ${f.estado}` : sql``}
      ${f.q ? sql`AND (p.nombres || ' ' || p.apellidos ILIKE ${'%' + f.q.replace(/[%_]/g, '') + '%'} OR p.dni LIKE ${f.q + '%'} OR p.codigo ILIKE ${f.q + '%'})` : sql``}
    GROUP BY p.id
    ORDER BY ventas DESC, monto_generado DESC, p.apellidos`;
}

export async function promotoresActivos() {
  return sql`SELECT id, codigo, nombres, apellidos, dni FROM promotores WHERE estado = 'activo' ORDER BY apellidos, nombres`;
}

export async function obtenerPromotor(id: number, u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  if (prom && prom !== id) throw new HttpError(403, 'Solo puedes ver tus propios resultados.');
  const [p] = await sql`SELECT * FROM promotores WHERE id = ${id}`;
  if (!p) throw new HttpError(404, 'Promotor no encontrado.');
  const mensual = await sql`
    SELECT to_char(date_trunc('month', fecha_registro), 'YYYY-MM') AS mes, count(*)::int AS ventas, sum(monto_total)::numeric AS monto
    FROM ventas v WHERE promotor_id = ${id} AND ${ESTADOS_VALIDOS} AND fecha_registro >= date_trunc('month', now()) - interval '11 months'
    GROUP BY 1 ORDER BY 1`;
  return { promotor: p, mensual };
}

export async function guardarPromotor(id: number | null, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requirePermiso(u, 'promotores.gestionar');
  const r = promotorSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  const f = r.data;
  const [dup] = await sql`SELECT dni, codigo FROM promotores WHERE (dni = ${f.dni} OR codigo = ${f.codigo}) AND id <> ${id ?? 0}`;
  if (dup) throw new HttpError(409, 'Ya existe un promotor con ese DNI o código.', dup.dni === f.dni ? { dni: 'DNI ya registrado.' } : { codigo: 'Código ya registrado.' });
  if (id) {
    const [antes] = await sql`SELECT * FROM promotores WHERE id = ${id}`;
    if (!antes) throw new HttpError(404, 'Promotor no encontrado.');
    const [row] = await sql`UPDATE promotores SET ${sql(f)}, actualizado_en = now() WHERE id = ${id} RETURNING *`;
    await auditar({ usuarioId: u.id, accion: 'editar', entidad: 'promotor', entidadId: id, cambios: diff(antes, f), ip });
    return row;
  }
  const [row] = await sql`INSERT INTO promotores ${sql(f)} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'crear', entidad: 'promotor', entidadId: row.id, cambios: f, ip });
  return row;
}
