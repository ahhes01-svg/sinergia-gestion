import { sql } from '../db/client.ts';
import { alcancePromotor, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';

const ZONA = 'America/Lima';

/** Indicadores del dashboard, siempre calculados desde la base de datos. */
export async function indicadores(u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const alcance = prom ? sql`AND v.promotor_id = ${prom}` : sql``;
  const validas = sql`v.estado NOT IN ('borrador', 'anulada')`;
  const hoy = sql`(now() AT TIME ZONE ${ZONA})::date`;
  const fechaLocal = sql`(v.fecha_registro AT TIME ZONE ${ZONA})`;

  const [k] = await sql`
    SELECT
      count(*) FILTER (WHERE ${validas})::int AS total_ventas,
      count(*) FILTER (WHERE ${validas} AND ${fechaLocal}::date = ${hoy})::int AS ventas_hoy,
      count(*) FILTER (WHERE ${validas} AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp))::int AS ventas_mes,
      count(*) FILTER (WHERE ${validas} AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp) - interval '1 month')::int AS ventas_mes_anterior,
      count(DISTINCT v.alumno_id) FILTER (WHERE ${validas})::int AS alumnos,
      count(*) FILTER (WHERE v.estado IN ('registrada', 'pendiente_validacion'))::int AS por_validar,
      count(*) FILTER (WHERE v.estado = 'observada')::int AS observadas,
      count(*) FILTER (WHERE v.estado = 'borrador')::int AS borradores,
      coalesce(sum(v.monto_total) FILTER (WHERE ${validas} AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp)), 0)::numeric AS monto_mes
    FROM ventas v WHERE TRUE ${alcance}`;
  const [p] = await sql`
    SELECT coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pagado'), 0)::numeric AS ingresos,
      coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pagado' AND date_trunc('month', pg.fecha_deposito) = date_trunc('month', ${hoy}::timestamp)), 0)::numeric AS ingresos_mes,
      count(DISTINCT v.id) FILTER (WHERE pg.estado = 'pendiente' AND (pg.es_inicial OR pg.fecha_vencimiento < ${hoy}))::int AS ventas_pendientes_pago,
      coalesce(sum(pg.monto) FILTER (WHERE pg.estado = 'pendiente' AND pg.fecha_vencimiento < ${hoy}), 0)::numeric AS monto_vencido
    FROM pagos pg JOIN ventas v ON v.id = pg.venta_id
    WHERE ${validas} ${alcance}`;

  const agrupar = (expr: ReturnType<typeof sql>, join: ReturnType<typeof sql>) => sql`
    SELECT ${expr} AS etiqueta, count(*)::int AS ventas, coalesce(sum(v.monto_total), 0)::numeric AS monto
    FROM ventas v ${join} WHERE ${validas} ${alcance}
    AND ${fechaLocal} >= date_trunc('month', ${hoy}::timestamp) - interval '11 months'
    GROUP BY 1 ORDER BY ventas DESC LIMIT 10`;

  const [mensual, porPrograma, porModalidad, porPromotor, porOrigen, comparacion] = await Promise.all([
    sql`SELECT to_char(m, 'YYYY-MM') AS mes, coalesce(x.ventas, 0)::int AS ventas, coalesce(x.monto, 0)::numeric AS monto
      FROM generate_series(date_trunc('month', ${hoy}::timestamp) - interval '11 months', date_trunc('month', ${hoy}::timestamp), interval '1 month') m
      LEFT JOIN (SELECT date_trunc('month', ${fechaLocal}) AS mm, count(*) AS ventas, sum(v.monto_total) AS monto
                 FROM ventas v WHERE ${validas} ${alcance} GROUP BY 1) x ON x.mm = m
      ORDER BY m`,
    agrupar(sql`coalesce(p.codigo, 'Sin programa')`, sql`LEFT JOIN programas p ON p.id = v.programa_id`),
    agrupar(sql`coalesce(m.nombre, 'Sin modalidad')`, sql`LEFT JOIN modalidades m ON m.id = v.modalidad_id`),
    agrupar(sql`coalesce(pr.nombres || ' ' || pr.apellidos, 'Sin promotor')`, sql`LEFT JOIN promotores pr ON pr.id = v.promotor_id`),
    agrupar(sql`coalesce(o.nombre, 'Sin origen')`, sql`LEFT JOIN origenes_referido o ON o.id = v.origen_referido_id`),
    // Ventas acumuladas por día: mes actual vs mes anterior
    sql`SELECT d::int AS dia,
        (SELECT count(*) FROM ventas v WHERE ${validas} ${alcance}
           AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp) AND extract(day FROM ${fechaLocal}) <= d)::int AS actual,
        (SELECT count(*) FROM ventas v WHERE ${validas} ${alcance}
           AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp) - interval '1 month' AND extract(day FROM ${fechaLocal}) <= d)::int AS anterior
      FROM generate_series(1, 31) d`,
  ]);
  const recientes = await sql`
    SELECT v.id, v.numero, v.fecha_registro, v.estado, v.monto_total, a.apellidos || ', ' || a.nombres AS alumno,
      p.codigo AS programa, pr.nombres || ' ' || pr.apellidos AS promotor
    FROM ventas v LEFT JOIN alumnos a ON a.id = v.alumno_id LEFT JOIN programas p ON p.id = v.programa_id
    LEFT JOIN promotores pr ON pr.id = v.promotor_id
    WHERE v.estado <> 'anulada' ${alcance} ORDER BY v.fecha_registro DESC LIMIT 6`;
  return { kpi: { ...k, ...p }, mensual, porPrograma, porModalidad, porPromotor, porOrigen, comparacion, recientes };
}
