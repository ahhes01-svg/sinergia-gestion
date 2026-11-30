import { endpoint } from '../../../lib/http';
import { listarVentas } from '../../../server/services/ventas';
import { filtrosDesdeUrl } from '../../../lib/filtros';
import { exportarReporte, type Formato } from '../../../server/reports/exportar';
import { ESTADOS_VENTA } from '../../../server/validation/comunes';
import { auditar } from '../../../server/services/auditoria';

export const GET = endpoint(async (ctx) => {
  const u = ctx.locals.usuario!;
  const formato = (['xlsx', 'csv', 'pdf'].includes(ctx.url.searchParams.get('formato') ?? '') ? ctx.url.searchParams.get('formato') : 'xlsx') as Formato;
  const { rows } = await listarVentas({ ...filtrosDesdeUrl(ctx.url), pagina: 1, porPagina: 10000 }, u);
  const rep = {
    titulo: 'Consulta de ventas',
    columnas: [
      { clave: 'numero', titulo: 'N.º venta', tipo: 'entero' as const }, { clave: 'fecha_registro', titulo: 'Fecha', tipo: 'fechahora' as const },
      { clave: 'tipo_txt', titulo: 'Tipo', tipo: 'texto' as const },
      { clave: 'alumno', titulo: 'Alumno', tipo: 'texto' as const }, { clave: 'dni', titulo: 'DNI', tipo: 'texto' as const },
      { clave: 'promotor', titulo: 'Promotor', tipo: 'texto' as const }, { clave: 'programa', titulo: 'Programa', tipo: 'texto' as const },
      { clave: 'cursos', titulo: 'Cursos', tipo: 'texto' as const }, { clave: 'ciclo', titulo: 'Ciclo', tipo: 'texto' as const },
      { clave: 'modalidad', titulo: 'Modalidad', tipo: 'texto' as const }, { clave: 'monto_total', titulo: 'Monto (S/)', tipo: 'moneda' as const },
      { clave: 'estado_txt', titulo: 'Estado', tipo: 'texto' as const },
    ],
    filas: rows.map((r) => ({ ...r, estado_txt: ESTADOS_VENTA[r.estado as keyof typeof ESTADOS_VENTA], tipo_txt: r.tipo_venta === 'recuperada' ? 'Recuperada' : 'Normal' })),
    totales: { monto_total: rows.filter((r) => r.estado !== 'anulada' && r.estado !== 'borrador').reduce((s, r) => s + Number(r.monto_total), 0) },
  };
  const out = await exportarReporte(rep, formato, { subtitulo: `${rows.length} registros`, generadoPor: u.nombre });
  await auditar({ usuarioId: u.id, accion: 'exportar', entidad: 'ventas', cambios: { formato, filtros: Object.fromEntries(ctx.url.searchParams), filas: rows.length } });
  const nombre = `ventas_${new Date().toISOString().slice(0, 10)}.${out.ext}`;
  return new Response(out.body as BodyInit, { headers: { 'Content-Type': out.tipo, 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'no-store' } });
});
