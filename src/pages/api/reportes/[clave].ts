import { endpoint, json, fechaQ } from '../../../lib/http';
import { generarReporte } from '../../../server/reports/definiciones';
import { exportarReporte, type Formato } from '../../../server/reports/exportar';
import { HttpError } from '../../../server/auth/permisos';
import { auditar } from '../../../server/services/auditoria';
import { fecha, hoyIso } from '../../../lib/format';

export const GET = endpoint(async (ctx) => {
  const u = ctx.locals.usuario!;
  const hasta = fechaQ(ctx.url.searchParams.get('hasta')) ?? hoyIso();
  const desde = fechaQ(ctx.url.searchParams.get('desde')) ?? hasta.slice(0, 8) + '01';
  if (desde > hasta) throw new HttpError(422, 'La fecha inicial no puede ser posterior a la final.');
  const rep = await generarReporte(String(ctx.params.clave), { desde, hasta }, u);
  if (!rep) throw new HttpError(404, 'Reporte no encontrado.');
  const formato = ctx.url.searchParams.get('formato') as Formato | null;
  if (!formato) return json(rep);
  if (!['xlsx', 'csv', 'pdf'].includes(formato)) throw new HttpError(400, 'Formato no válido.');
  const out = await exportarReporte(rep, formato, { subtitulo: `Del ${fecha(desde)} al ${fecha(hasta)}${u.rol === 'vendedor' ? ' · ' + u.nombre : ''}`, generadoPor: u.nombre });
  await auditar({ usuarioId: u.id, accion: 'exportar', entidad: 'reporte', cambios: { reporte: ctx.params.clave, formato, desde, hasta, filas: rep.filas.length } });
  return new Response(out.body as BodyInit, { headers: { 'Content-Type': out.tipo, 'Content-Disposition': `attachment; filename="reporte_${ctx.params.clave}_${desde}_${hasta}.${out.ext}"`, 'Cache-Control': 'no-store' } });
});
