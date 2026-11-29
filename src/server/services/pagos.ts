import { z } from 'zod';
import { sql } from '../db/client.ts';
import { HttpError, alcancePromotor, puede, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff } from './auditoria.ts';
import { fecha, idCat, monto, opcional, txt, erroresPorCampo } from '../validation/comunes.ts';

export const pagoSchema = z.object({
  conceptoId: idCat('Selecciona el concepto.'),
  numeroCuota: opcional(z.coerce.number().int().min(1).max(60)),
  monto,
  fechaVencimiento: opcional(fecha),
  fechaDeposito: opcional(fecha),
  codigoOperacion: opcional(z.string().trim().regex(/^[A-Za-z0-9-]{4,40}$/, 'Código de operación inválido (4 a 40 letras, números o guiones).')),
  estado: z.enum(['pendiente', 'pagado']),
  observaciones: txt(1000),
}).superRefine((p, ctx) => {
  if (p.estado === 'pagado' && !p.fechaDeposito) ctx.addIssue({ code: 'custom', path: ['fechaDeposito'], message: 'Indica la fecha de depósito.' });
  if (p.estado === 'pagado' && !p.codigoOperacion) ctx.addIssue({ code: 'custom', path: ['codigoOperacion'], message: 'Indica el código de operación.' });
});

async function ventaAccesible(ventaId: number, u: UsuarioSesion) {
  const [v] = await sql`SELECT id, numero, estado, promotor_id, registrado_por FROM ventas WHERE id = ${ventaId}`;
  if (!v) throw new HttpError(404, 'Venta no encontrada.');
  const prom = alcancePromotor(u);
  if (prom && v.promotor_id !== prom) throw new HttpError(403, 'No tienes acceso a esta venta.');
  if (v.estado === 'anulada') throw new HttpError(409, 'La venta está anulada; no admite pagos.');
  return v;
}

async function verificarOperacion(codigo: string | null | undefined, excluirId: number) {
  if (!codigo) return;
  const [dup] = await sql`SELECT v.numero FROM pagos pg JOIN ventas v ON v.id = pg.venta_id
    WHERE pg.codigo_operacion = ${codigo} AND pg.estado <> 'anulado' AND pg.id <> ${excluirId}`;
  if (dup) throw new HttpError(409, `El código de operación ya está registrado en la venta N.º ${dup.numero}.`, { codigoOperacion: 'Código ya registrado.' });
}

const fila = (p: z.infer<typeof pagoSchema>) => ({
  concepto_id: p.conceptoId, numero_cuota: p.numeroCuota ?? null, monto: p.monto, fecha_vencimiento: p.fechaVencimiento ?? null,
  fecha_deposito: p.fechaDeposito ?? null, codigo_operacion: p.codigoOperacion ?? null, estado: p.estado, observaciones: p.observaciones ?? null,
});

export async function registrarPago(ventaId: number, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requireUsuario(u);
  const v = await ventaAccesible(ventaId, u);
  const r = pagoSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  await verificarOperacion(r.data.codigoOperacion, 0);
  const [row] = await sql`INSERT INTO pagos ${sql({ ...fila(r.data), venta_id: ventaId, registrado_por: u.id })} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'registrar_pago', entidad: 'venta', entidadId: ventaId, cambios: { pago: row.id, ...fila(r.data) }, ip });
  return { ...row, venta_numero: v.numero };
}

export async function actualizarPago(pagoId: number, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requireUsuario(u);
  const [antes] = await sql`SELECT * FROM pagos WHERE id = ${pagoId}`;
  if (!antes) throw new HttpError(404, 'Pago no encontrado.');
  await ventaAccesible(antes.venta_id, u);
  if (antes.estado === 'anulado') throw new HttpError(409, 'El pago está anulado.');
  if (antes.estado === 'pagado' && !puede(u, 'pagos.gestionar')) throw new HttpError(403, 'Solo Supervisión puede modificar un pago ya confirmado.');
  const r = pagoSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  await verificarOperacion(r.data.codigoOperacion, pagoId);
  const nuevo = fila(r.data);
  const [row] = await sql`UPDATE pagos SET ${sql(nuevo)}, actualizado_por = ${u.id}, actualizado_en = now() WHERE id = ${pagoId} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'editar_pago', entidad: 'venta', entidadId: antes.venta_id, cambios: { pago: pagoId, ...diff(antes, nuevo) }, ip });
  return row;
}

export async function anularPago(pagoId: number, motivo: string, u: UsuarioSesion, ip?: string | null) {
  requireUsuario(u);
  if (!puede(u, 'pagos.gestionar')) throw new HttpError(403, 'Solo Supervisión o Administración pueden anular pagos.');
  if (!motivo?.trim()) throw new HttpError(422, 'Indica el motivo.', { motivo: 'Indica el motivo.' });
  const [p] = await sql`SELECT * FROM pagos WHERE id = ${pagoId}`;
  if (!p) throw new HttpError(404, 'Pago no encontrado.');
  if (p.estado === 'anulado') return p;
  const [row] = await sql`UPDATE pagos SET estado = 'anulado', observaciones = concat_ws(' · ', observaciones, ${'Anulado: ' + motivo.trim()}),
    actualizado_por = ${u.id}, actualizado_en = now() WHERE id = ${pagoId} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'anular_pago', entidad: 'venta', entidadId: p.venta_id, cambios: { pago: pagoId }, motivo, ip });
  return row;
}

export interface FiltrosPagos { q?: string; estado?: string; conceptoId?: number; desde?: string; hasta?: string; vencidos?: boolean; pagina?: number; porPagina?: number }

export async function listarPagos(f: FiltrosPagos, u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const porPagina = Math.min(f.porPagina ?? 25, 500);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const q = f.q?.trim().replace(/[%_]/g, '');
  const fechaRef = sql`coalesce(pg.fecha_deposito, pg.fecha_vencimiento)`;
  const rows = await sql`
    SELECT pg.*, v.numero AS venta_numero, v.estado AS venta_estado, a.dni, a.apellidos || ', ' || a.nombres AS alumno,
      ci.nombre AS concepto, pr.nombres || ' ' || pr.apellidos AS promotor,
      (pg.estado = 'pendiente' AND pg.fecha_vencimiento < current_date) AS vencido,
      count(*) OVER()::int AS total_filas
    FROM pagos pg JOIN ventas v ON v.id = pg.venta_id LEFT JOIN alumnos a ON a.id = v.alumno_id
    JOIN conceptos_inversion ci ON ci.id = pg.concepto_id LEFT JOIN promotores pr ON pr.id = v.promotor_id
    WHERE v.estado <> 'borrador'
      ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
      ${q ? (/^\d+$/.test(q) ? sql`AND (a.dni LIKE ${q + '%'} OR v.numero = ${Number(q.slice(0, 9))} OR pg.codigo_operacion = ${q})` : sql`AND (a.apellidos || ' ' || a.nombres ILIKE ${'%' + q + '%'} OR pg.codigo_operacion ILIKE ${q + '%'})`) : sql``}
      ${f.estado && ['pendiente', 'pagado', 'anulado'].includes(f.estado) ? sql`AND pg.estado = ${f.estado}` : sql``}
      ${f.vencidos ? sql`AND pg.estado = 'pendiente' AND pg.fecha_vencimiento < current_date` : sql``}
      ${f.conceptoId ? sql`AND pg.concepto_id = ${f.conceptoId}` : sql``}
      ${f.desde ? sql`AND ${fechaRef} >= ${f.desde}::date` : sql``}
      ${f.hasta ? sql`AND ${fechaRef} <= ${f.hasta}::date` : sql``}
    ORDER BY ${fechaRef} DESC NULLS LAST, pg.id DESC
    LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`;
  const [resumen] = await sql`
    SELECT coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pagado'), 0)::numeric AS cobrado,
      coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pendiente'), 0)::numeric AS pendiente,
      coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pendiente' AND pg.fecha_vencimiento < current_date), 0)::numeric AS vencido,
      count(*) FILTER (WHERE pg.estado = 'pendiente' AND pg.fecha_vencimiento < current_date)::int AS cuotas_vencidas
    FROM pagos pg JOIN ventas v ON v.id = pg.venta_id
    WHERE v.estado NOT IN ('borrador', 'anulada') ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}`;
  return { rows, total: (rows[0]?.total_filas as number) ?? 0, pagina, porPagina, resumen };
}
