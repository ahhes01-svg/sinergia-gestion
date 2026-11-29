import { sql, type Db } from '../db/client.ts';
import { HttpError, alcancePromotor, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff } from './auditoria.ts';
import { alumnoSchema } from '../validation/venta.ts';
import { erroresPorCampo } from '../validation/comunes.ts';

const COLS = ['dni', 'apellidos', 'nombres', 'correo', 'celular', 'telefono_referencia', 'parentesco_referencia',
  'ciudad', 'sector', 'profesion', 'grado_academico', 'edad', 'direccion'] as const;

export function aFila(a: Record<string, any>) {
  return {
    dni: a.dni, apellidos: a.apellidos ?? null, nombres: a.nombres ?? null, correo: a.correo ?? null,
    celular: a.celular ?? null, telefono_referencia: a.telefonoReferencia ?? null,
    parentesco_referencia: a.parentescoReferencia ?? null, ciudad: a.ciudad ?? null, sector: a.sector ?? null,
    profesion: a.profesion ?? null, grado_academico: a.gradoAcademico ?? null, edad: a.edad ?? null,
    direccion: a.direccion ?? null,
  };
}

/**
 * Crea o actualiza al alumno por DNI dentro de una transacción.
 * Los campos vacíos no borran datos existentes (solo completan o corrigen).
 */
export async function upsertAlumno(tx: Db, a: Record<string, any>, u: UsuarioSesion, ip?: string | null): Promise<number> {
  const fila = aFila(a);
  const [existente] = await tx`SELECT * FROM alumnos WHERE dni = ${fila.dni} FOR UPDATE`;
  if (!existente) {
    const [row] = await tx`INSERT INTO alumnos ${tx({ ...fila, creado_por: u.id })} RETURNING id`;
    await auditar({ usuarioId: u.id, accion: 'crear', entidad: 'alumno', entidadId: row.id, cambios: fila, ip }, tx);
    return row.id;
  }
  const merged: Record<string, unknown> = {};
  for (const c of COLS) merged[c] = (fila as any)[c] ?? existente[c];
  const cambios = diff(existente, merged);
  if (Object.keys(cambios).length) {
    await tx`UPDATE alumnos SET ${tx(merged as any, COLS as any)}, actualizado_por = ${u.id}, actualizado_en = now() WHERE id = ${existente.id}`;
    await auditar({ usuarioId: u.id, accion: 'editar', entidad: 'alumno', entidadId: existente.id, cambios, ip }, tx);
  }
  return existente.id;
}

/** Búsqueda por DNI exacto para autocompletar el formulario y evitar duplicados. */
export async function buscarPorDni(dni: string, u: UsuarioSesion) {
  requireUsuario(u);
  if (!/^\d{8}$/.test(dni)) return null;
  const [a] = await sql`
    SELECT a.*, (SELECT count(*)::int FROM ventas v WHERE v.alumno_id = a.id AND v.estado <> 'anulada') AS ventas
    FROM alumnos a WHERE a.dni = ${dni}`;
  if (!a) return null;
  // Inscripciones anteriores: sirven para enlazar una venta recuperada con la que quedó inconclusa
  a.historial = await sql`
    SELECT v.id, v.numero, v.estado, v.fecha_registro, p.codigo AS programa, p.nombre AS programa_nombre,
      (SELECT count(*)::int FROM pagos g WHERE g.venta_id = v.id AND g.estado = 'pendiente' AND g.fecha_vencimiento < current_date) AS cuotas_vencidas
    FROM ventas v LEFT JOIN programas p ON p.id = v.programa_id
    WHERE v.alumno_id = ${a.id} AND v.estado <> 'borrador'
    ORDER BY v.fecha_registro DESC LIMIT 20`;
  return a;
}

export async function listarAlumnos(f: { q?: string; multiples?: boolean; pagina?: number; porPagina?: number }, u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const porPagina = Math.min(f.porPagina ?? 25, 100);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const q = f.q?.trim();
  const where = sql`
    WHERE TRUE
    ${prom ? sql`AND EXISTS (SELECT 1 FROM ventas v WHERE v.alumno_id = a.id AND v.promotor_id = ${prom})` : sql``}
    ${q ? (/^\d+$/.test(q) ? sql`AND a.dni LIKE ${q + '%'}` : sql`AND (a.apellidos || ' ' || a.nombres) ILIKE ${'%' + q.replace(/[%_]/g, '') + '%'}`) : sql``}`;
  const rows = await sql`
    SELECT a.id, a.dni, a.apellidos, a.nombres, a.celular, a.correo, a.ciudad, a.sector, a.profesion,
      count(v.id) FILTER (WHERE v.estado <> 'anulada')::int AS inscripciones,
      max(v.fecha_registro) AS ultima_venta, count(*) OVER()::int AS total
    FROM alumnos a LEFT JOIN ventas v ON v.alumno_id = a.id
    ${where}
    GROUP BY a.id
    ${f.multiples ? sql`HAVING count(v.id) FILTER (WHERE v.estado <> 'anulada') > 1` : sql``}
    ORDER BY a.apellidos, a.nombres
    LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`;
  return { rows, total: rows[0]?.total ?? 0, pagina, porPagina };
}

export async function obtenerAlumno(id: number, u: UsuarioSesion) {
  const prom = alcancePromotor(requireUsuario(u));
  const [a] = await sql`SELECT a.*, uc.nombre AS creado_por_nombre, ua.nombre AS actualizado_por_nombre
    FROM alumnos a LEFT JOIN usuarios uc ON uc.id = a.creado_por LEFT JOIN usuarios ua ON ua.id = a.actualizado_por
    WHERE a.id = ${id}`;
  if (!a) throw new HttpError(404, 'Alumno no encontrado.');
  if (prom) {
    const [ok] = await sql`SELECT 1 FROM ventas WHERE alumno_id = ${id} AND promotor_id = ${prom} LIMIT 1`;
    if (!ok) throw new HttpError(403, 'No tienes acceso a este alumno.');
  }
  const ventas = await sql`
    SELECT v.id, v.numero, v.fecha_registro, v.estado, v.monto_total, p.codigo AS programa, p.nombre AS programa_nombre,
      m.nombre AS modalidad, c.codigo AS ciclo, pr.nombres || ' ' || pr.apellidos AS promotor,
      (SELECT string_agg(cu.codigo, ', ' ORDER BY cu.codigo) FROM venta_cursos vc JOIN cursos cu ON cu.id = vc.curso_id WHERE vc.venta_id = v.id) AS cursos
    FROM ventas v LEFT JOIN programas p ON p.id = v.programa_id LEFT JOIN modalidades m ON m.id = v.modalidad_id
    LEFT JOIN ciclos c ON c.id = v.ciclo_id LEFT JOIN promotores pr ON pr.id = v.promotor_id
    WHERE v.alumno_id = ${id} ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
    ORDER BY v.fecha_registro DESC`;
  const pagos = await sql`
    SELECT pg.*, v.numero AS venta_numero, ci.nombre AS concepto
    FROM pagos pg JOIN ventas v ON v.id = pg.venta_id JOIN conceptos_inversion ci ON ci.id = pg.concepto_id
    WHERE v.alumno_id = ${id} ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
    ORDER BY coalesce(pg.fecha_deposito, pg.fecha_vencimiento) DESC NULLS LAST, pg.id DESC`;
  return { alumno: a, ventas, pagos };
}

export async function actualizarAlumno(id: number, data: unknown, u: UsuarioSesion, ip?: string | null) {
  await obtenerAlumno(id, u); // valida acceso
  const r = alumnoSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  const fila = aFila(r.data);
  const [antes] = await sql`SELECT * FROM alumnos WHERE id = ${id}`;
  if (fila.dni !== antes.dni) {
    const [dup] = await sql`SELECT id FROM alumnos WHERE dni = ${fila.dni} AND id <> ${id}`;
    if (dup) throw new HttpError(409, 'Ya existe otro alumno con ese DNI.', { dni: 'DNI ya registrado.' });
  }
  const cambios = diff(antes, fila);
  if (!Object.keys(cambios).length) return antes;
  const [row] = await sql`UPDATE alumnos SET ${sql(fila as any, COLS as any)}, actualizado_por = ${u.id}, actualizado_en = now()
    WHERE id = ${id} RETURNING *`;
  await auditar({ usuarioId: u.id, accion: 'editar', entidad: 'alumno', entidadId: id, cambios, ip });
  return row;
}
