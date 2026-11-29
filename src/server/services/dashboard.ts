import { sql } from '../db/client.ts';
import { alcancePromotor, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';

const ZONA = 'America/Lima';

/** Indicadores del dashboard, siempre calculados desde la base de datos. */
export async function indicadores(u: UsuarioSesion, anioPedido?: number) {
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
  // Año del gráfico mensual (por defecto el actual) y años con ventas para el selector
  const anios = (await sql`SELECT DISTINCT extract(year FROM ${fechaLocal})::int AS a FROM ventas v WHERE ${validas} ${alcance}
    UNION SELECT extract(year FROM ${hoy})::int ORDER BY 1 DESC`).map((r) => r.a as number);
  const anio = anioPedido && anios.includes(anioPedido) ? anioPedido : anios[0];
  const [porAnio, extra, promotores] = await Promise.all([
    sql`SELECT m::int AS mes,
        count(v.id) FILTER (WHERE v.tipo_venta = 'normal')::int AS normal,
        count(v.id) FILTER (WHERE v.tipo_venta = 'recuperada')::int AS recuperada,
        coalesce(sum(v.monto_total), 0)::numeric AS monto
      FROM generate_series(1, 12) m
      LEFT JOIN ventas v ON ${validas} ${alcance} AND extract(year FROM ${fechaLocal}) = ${anio} AND extract(month FROM ${fechaLocal}) = m
      GROUP BY m ORDER BY m`,
    sql`SELECT
        count(*) FILTER (WHERE ${validas} AND v.tipo_venta = 'recuperada')::int AS recuperadas,
        count(*) FILTER (WHERE ${validas} AND v.tipo_venta = 'recuperada' AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp))::int AS recuperadas_mes,
        count(*) FILTER (WHERE ${validas} AND v.tipo_venta = 'recuperada' AND date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp) - interval '1 month')::int AS recuperadas_mes_anterior,
        coalesce(sum(v.descuento) FILTER (WHERE ${validas} AND v.tipo_venta = 'recuperada'), 0)::numeric AS descuentos,
        count(*) FILTER (WHERE ${validas} AND extract(year FROM ${fechaLocal}) = ${anio})::int AS ventas_anio,
        count(*) FILTER (WHERE ${validas} AND extract(year FROM ${fechaLocal}) = ${anio} - 1)::int AS ventas_anio_anterior,
        (SELECT count(*) FROM alumnos a WHERE date_trunc('month', a.creado_en AT TIME ZONE ${ZONA}) = date_trunc('month', ${hoy}::timestamp)
           AND EXISTS (SELECT 1 FROM ventas x WHERE x.alumno_id = a.id AND x.estado NOT IN ('borrador', 'anulada') ${prom ? sql`AND x.promotor_id = ${prom}` : sql``}))::int AS alumnos_mes,
        (SELECT coalesce(sum(pg.monto), 0) FROM pagos pg JOIN ventas x ON x.id = pg.venta_id WHERE pg.estado = 'pagado' AND x.estado NOT IN ('borrador', 'anulada')
           ${prom ? sql`AND x.promotor_id = ${prom}` : sql``} AND date_trunc('month', pg.fecha_deposito) = date_trunc('month', ${hoy}::timestamp) - interval '1 month')::numeric AS ingresos_mes_anterior,
        (SELECT coalesce(sum(pg.monto), 0) FROM pagos pg JOIN ventas x ON x.id = pg.venta_id WHERE pg.estado <> 'anulado' AND x.estado NOT IN ('borrador', 'anulada')
           ${prom ? sql`AND x.promotor_id = ${prom}` : sql``} AND (pg.es_inicial OR pg.fecha_vencimiento <= ${hoy}))::numeric AS exigible
      FROM ventas v WHERE TRUE ${alcance}`,
    prom ? sql`SELECT NULL LIMIT 0` : sql`
      SELECT pr.id, pr.nombres || ' ' || pr.apellidos AS nombre, pr.codigo, pr.estado,
        count(v.id) FILTER (WHERE date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp))::int AS ventas_mes,
        count(v.id) FILTER (WHERE date_trunc('month', ${fechaLocal}) = date_trunc('month', ${hoy}::timestamp) - interval '1 month')::int AS ventas_mes_anterior,
        count(v.id)::int AS ventas, coalesce(sum(v.monto_total), 0)::numeric AS monto
      FROM promotores pr LEFT JOIN ventas v ON v.promotor_id = pr.id AND ${validas}
      GROUP BY pr.id ORDER BY ventas_mes DESC, ventas DESC LIMIT 5`,
  ]);
  const tabla = await sql`
    SELECT v.id, v.numero, v.fecha_registro, v.estado, v.tipo_venta, v.monto_total, a.apellidos || ', ' || a.nombres AS alumno, a.dni,
      p.codigo AS programa,
      coalesce((SELECT sum(g.monto) FROM pagos g WHERE g.venta_id = v.id AND g.estado = 'pagado'), 0)::numeric AS cobrado
    FROM ventas v LEFT JOIN alumnos a ON a.id = v.alumno_id LEFT JOIN programas p ON p.id = v.programa_id
    WHERE v.estado NOT IN ('anulada', 'borrador') ${alcance} ORDER BY v.fecha_registro DESC LIMIT 50`;
  const recientes = await sql`
    SELECT v.id, v.numero, v.fecha_registro, v.estado, v.monto_total, a.apellidos || ', ' || a.nombres AS alumno,
      p.codigo AS programa, pr.nombres || ' ' || pr.apellidos AS promotor
    FROM ventas v LEFT JOIN alumnos a ON a.id = v.alumno_id LEFT JOIN programas p ON p.id = v.programa_id
    LEFT JOIN promotores pr ON pr.id = v.promotor_id
    WHERE v.estado <> 'anulada' ${alcance} ORDER BY v.fecha_registro DESC LIMIT 6`;
  return { kpi: { ...k, ...p, ...extra[0] }, anio, anios, porAnio, promotores, tabla, mensual, porPrograma, porModalidad, porPromotor, porOrigen, comparacion, recientes };
}

/** Avisos de la barra superior: pendientes que requieren atención del usuario. */
export async function avisos(u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const alcance = prom ? sql`AND v.promotor_id = ${prom}` : sql``;
  const [a] = await sql`
    SELECT
      count(*) FILTER (WHERE v.estado IN ('registrada', 'pendiente_validacion'))::int AS por_validar,
      count(*) FILTER (WHERE v.estado = 'observada')::int AS observadas,
      count(*) FILTER (WHERE v.estado = 'borrador')::int AS borradores,
      (SELECT count(*) FROM pagos pg JOIN ventas x ON x.id = pg.venta_id WHERE pg.estado = 'pendiente'
         AND pg.fecha_vencimiento < (now() AT TIME ZONE ${ZONA})::date AND x.estado NOT IN ('borrador', 'anulada')
         ${prom ? sql`AND x.promotor_id = ${prom}` : sql``})::int AS cuotas_vencidas
    FROM ventas v WHERE TRUE ${alcance}`;
  return a as { por_validar: number; observadas: number; borradores: number; cuotas_vencidas: number };
}
