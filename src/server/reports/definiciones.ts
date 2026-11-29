import { sql } from '../db/client.ts';
import { alcancePromotor, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';

export type TipoColumna = 'texto' | 'entero' | 'moneda' | 'fecha' | 'fechahora' | 'porcentaje';
export interface Columna { clave: string; titulo: string; tipo: TipoColumna }
export interface Reporte { titulo: string; columnas: Columna[]; filas: Record<string, unknown>[]; totales?: Record<string, number> }
export interface Rango { desde: string; hasta: string }

const ZONA = 'America/Lima';
const fl = sql`(v.fecha_registro AT TIME ZONE ${ZONA})`;
const VALIDAS = sql`v.estado NOT IN ('borrador', 'anulada')`;

const colsAgregado = (titulo: string): Columna[] => [
  { clave: 'etiqueta', titulo, tipo: 'texto' },
  { clave: 'ventas', titulo: 'Ventas', tipo: 'entero' },
  { clave: 'alumnos', titulo: 'Alumnos', tipo: 'entero' },
  { clave: 'monto', titulo: 'Monto comprometido (S/)', tipo: 'moneda' },
  { clave: 'cobrado', titulo: 'Cobrado (S/)', tipo: 'moneda' },
  { clave: 'participacion', titulo: 'Participación', tipo: 'porcentaje' },
];

function rangoYAlcance(r: Rango, u: UsuarioSesion) {
  const prom = alcancePromotor(u);
  return sql`AND ${fl} >= ${r.desde}::date AND ${fl} < ${r.hasta}::date + 1 ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}`;
}

async function agregado(etiqueta: any, joins: any, r: Rango, u: UsuarioSesion, orden: 'ventas' | 'etiqueta' = 'ventas', fromVentas: any = sql`ventas v`) {
  const filas = await sql`
    SELECT ${etiqueta} AS etiqueta, count(DISTINCT v.id)::int AS ventas, count(DISTINCT v.alumno_id)::int AS alumnos,
      (SELECT coalesce(sum(t.monto_total), 0) FROM ventas t WHERE t.id = ANY(array_agg(v.id)))::numeric AS monto,
      (SELECT coalesce(sum(pg.monto), 0) FROM pagos pg WHERE pg.venta_id = ANY(array_agg(v.id)) AND pg.estado = 'pagado')::numeric AS cobrado
    FROM ${fromVentas} ${joins}
    WHERE ${VALIDAS} ${rangoYAlcance(r, u)}
    GROUP BY 1 ORDER BY ${orden === 'ventas' ? sql`ventas DESC, etiqueta` : sql`etiqueta`}`;
  const totalVentas = filas.reduce((s, f) => s + f.ventas, 0);
  return filas.map((f) => ({ ...f, participacion: totalVentas ? f.ventas / totalVentas : 0 }));
}

type Generador = (r: Rango, u: UsuarioSesion) => Promise<Omit<Reporte, 'titulo'>>;

const simple = (titulo: string, etiqueta: any, joins: any, orden: 'ventas' | 'etiqueta' = 'ventas', from?: any): Generador =>
  async (r, u) => ({ columnas: colsAgregado(titulo), filas: await agregado(etiqueta, joins, r, u, orden, from) });

export const REPORTES: Record<string, { titulo: string; grupo: string; generar: Generador }> = {
  dia: { titulo: 'Ventas por día', grupo: 'Periodo', generar: simple('Fecha', sql`to_char(${fl}, 'YYYY-MM-DD')`, sql``, 'etiqueta') },
  mes: { titulo: 'Ventas por mes', grupo: 'Periodo', generar: simple('Mes', sql`to_char(${fl}, 'YYYY-MM')`, sql``, 'etiqueta') },
  anio: { titulo: 'Ventas por año', grupo: 'Periodo', generar: simple('Año', sql`to_char(${fl}, 'YYYY')`, sql``, 'etiqueta') },
  promotor: { titulo: 'Ventas por promotor', grupo: 'Comercial', generar: simple('Promotor', sql`coalesce(pr.apellidos || ', ' || pr.nombres, 'Sin promotor')`, sql`LEFT JOIN promotores pr ON pr.id = v.promotor_id`) },
  programa: { titulo: 'Ventas por programa', grupo: 'Académico', generar: simple('Programa', sql`coalesce(p.codigo || ' — ' || p.nombre, 'Sin programa')`, sql`LEFT JOIN programas p ON p.id = v.programa_id`) },
  curso: { titulo: 'Ventas por curso', grupo: 'Académico', generar: simple('Curso', sql`cu.codigo || ' — ' || cu.nombre`, sql`JOIN venta_cursos vc ON vc.venta_id = v.id JOIN cursos cu ON cu.id = vc.curso_id`) },
  modalidad: { titulo: 'Ventas por modalidad', grupo: 'Académico', generar: simple('Modalidad', sql`coalesce(m.nombre, 'Sin modalidad')`, sql`LEFT JOIN modalidades m ON m.id = v.modalidad_id`) },
  origen: { titulo: 'Ventas por origen de referido', grupo: 'Comercial', generar: simple('Origen', sql`coalesce(o.nombre, 'Sin origen')`, sql`LEFT JOIN origenes_referido o ON o.id = v.origen_referido_id`) },
  promocion: { titulo: 'Ventas por tipo de promoción', grupo: 'Comercial', generar: simple('Promoción', sql`coalesce(pm.nombre, 'Sin promoción')`, sql`LEFT JOIN promociones pm ON pm.id = v.promocion_id`) },
  ciudad: { titulo: 'Inscripciones por ciudad', grupo: 'Alumnos', generar: simple('Ciudad', sql`coalesce(nullif(trim(a.ciudad), ''), 'Sin ciudad')`, sql`JOIN alumnos a ON a.id = v.alumno_id`) },
  sector: { titulo: 'Inscripciones por sector', grupo: 'Alumnos', generar: simple('Sector', sql`CASE a.sector WHEN 'publico' THEN 'Público' WHEN 'privado' THEN 'Privado' WHEN 'otros' THEN 'Otros' ELSE 'Sin sector' END`, sql`JOIN alumnos a ON a.id = v.alumno_id`) },
  conceptos: {
    titulo: 'Ingresos por concepto de inversión', grupo: 'Pagos',
    generar: async (r, u) => {
      const prom = alcancePromotor(u);
      const filas = await sql`
        SELECT ci.nombre AS etiqueta, count(*)::int AS pagos, count(DISTINCT pg.venta_id)::int AS ventas, sum(pg.monto)::numeric AS monto
        FROM pagos pg JOIN ventas v ON v.id = pg.venta_id JOIN conceptos_inversion ci ON ci.id = pg.concepto_id
        WHERE pg.estado = 'pagado' AND v.estado <> 'anulada' AND pg.fecha_deposito BETWEEN ${r.desde}::date AND ${r.hasta}::date
          ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
        GROUP BY 1 ORDER BY monto DESC`;
      const total = filas.reduce((s, f) => s + Number(f.monto), 0);
      return {
        columnas: [
          { clave: 'etiqueta', titulo: 'Concepto', tipo: 'texto' }, { clave: 'pagos', titulo: 'Pagos', tipo: 'entero' },
          { clave: 'ventas', titulo: 'Ventas', tipo: 'entero' }, { clave: 'monto', titulo: 'Ingresos (S/)', tipo: 'moneda' },
          { clave: 'participacion', titulo: 'Participación', tipo: 'porcentaje' },
        ],
        filas: filas.map((f) => ({ ...f, participacion: total ? Number(f.monto) / total : 0 })),
      };
    },
  },
  anuladas: {
    titulo: 'Ventas anuladas y observadas', grupo: 'Control',
    generar: async (r, u) => {
      const prom = alcancePromotor(u);
      const filas = await sql`
        SELECT v.numero, v.fecha_registro, CASE v.estado WHEN 'anulada' THEN 'Anulada' ELSE 'Observada' END AS estado,
          a.dni, a.apellidos || ', ' || a.nombres AS alumno, pr.nombres || ' ' || pr.apellidos AS promotor,
          v.monto_total AS monto, v.motivo_estado AS motivo, coalesce(un.nombre, ua.nombre) AS responsable
        FROM ventas v LEFT JOIN alumnos a ON a.id = v.alumno_id LEFT JOIN promotores pr ON pr.id = v.promotor_id
        LEFT JOIN usuarios un ON un.id = v.anulado_por LEFT JOIN usuarios ua ON ua.id = v.actualizado_por
        WHERE v.estado IN ('anulada', 'observada') AND ${fl} >= ${r.desde}::date AND ${fl} < ${r.hasta}::date + 1
          ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
        ORDER BY v.fecha_registro DESC`;
      return {
        columnas: [
          { clave: 'numero', titulo: 'N.º venta', tipo: 'entero' }, { clave: 'fecha_registro', titulo: 'Fecha', tipo: 'fechahora' },
          { clave: 'estado', titulo: 'Estado', tipo: 'texto' }, { clave: 'dni', titulo: 'DNI', tipo: 'texto' },
          { clave: 'alumno', titulo: 'Alumno', tipo: 'texto' }, { clave: 'promotor', titulo: 'Promotor', tipo: 'texto' },
          { clave: 'monto', titulo: 'Monto (S/)', tipo: 'moneda' }, { clave: 'motivo', titulo: 'Motivo', tipo: 'texto' },
          { clave: 'responsable', titulo: 'Responsable', tipo: 'texto' },
        ],
        filas,
      };
    },
  },
};

export async function generarReporte(clave: string, r: Rango, u: UsuarioSesion): Promise<Reporte | null> {
  requireUsuario(u);
  const def = REPORTES[clave];
  if (!def) return null;
  const res = await def.generar(r, u);
  if (clave === 'curso') return { titulo: def.titulo, ...res }; // una venta puede tener varios cursos: no se suman totales
  const totales: Record<string, number> = {};
  for (const c of res.columnas) {
    if ((c.tipo === 'entero' || c.tipo === 'moneda') && c.clave !== 'numero')
      totales[c.clave] = res.filas.reduce((s, f) => s + Number(f[c.clave] ?? 0), 0);
  }
  if (res.columnas.some((c) => c.clave === 'participacion')) totales.participacion = res.filas.length ? 1 : 0;
  return { titulo: def.titulo, ...res, totales };
}
