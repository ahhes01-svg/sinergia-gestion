import { sql, type Tx } from '../db/client.ts';
import { HttpError, alcancePromotor, puede, requirePermiso, requireUsuario, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff, historial } from './auditoria.ts';
import { upsertAlumno } from './alumnos.ts';
import { borradorSchema, cambioEstadoSchema, ventaSchema, type BorradorInput } from '../validation/venta.ts';
import { erroresPorCampo } from '../validation/comunes.ts';

export type ModoGuardado = 'borrador' | 'registrar';
type EstadoVenta = 'borrador' | 'registrada' | 'pendiente_validacion' | 'validada' | 'observada' | 'anulada';

// ---------------------------------------------------------------- utilidades

/** Suma meses a una fecha ISO conservando el día (ajustado al último día del mes si no existe). */
export function sumarMeses(fechaIso: string, meses: number): string {
  const [y, m, d] = fechaIso.split('-').map(Number);
  const objetivo = new Date(Date.UTC(y, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(objetivo.getUTCFullYear(), objetivo.getUTCMonth() + 1, 0)).getUTCDate();
  objetivo.setUTCDate(Math.min(d, ultimo));
  return objetivo.toISOString().slice(0, 10);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function calcularTotal(montoInicial: number | null | undefined, mensualidad: number | null | undefined, cuotas: number | null | undefined) {
  return r2((montoInicial ?? 0) + (mensualidad ?? 0) * (cuotas ?? 0));
}

/** Valida la coherencia de la venta con los catálogos (existencia, estado activo, curso ↔ programa). */
async function validarCatalogos(tx: Tx, v: BorradorInput, completo: boolean) {
  const errores: Record<string, string> = {};
  const checks: [keyof BorradorInput, string][] = [
    ['origenReferidoId', 'origenes_referido'], ['cicloId', 'ciclos'], ['programaId', 'programas'],
    ['certificacionId', 'certificaciones'], ['modalidadId', 'modalidades'], ['duracionId', 'duraciones'],
    ['promocionId', 'promociones'],
  ];
  for (const [campo, tabla] of checks) {
    const id = v[campo] as number | null | undefined;
    if (!id) continue;
    const [row] = await tx`SELECT id FROM ${tx(tabla)} WHERE id = ${id}`;
    if (!row) errores[campo] = 'Opción no válida.';
  }
  if (v.tipoVenta === 'recuperada' && v.ventaOrigenId) {
    const [o] = await tx`SELECT a.dni FROM ventas o JOIN alumnos a ON a.id = o.alumno_id WHERE o.id = ${v.ventaOrigenId}`;
    if (!o) errores.ventaOrigenId = 'La venta anterior no existe.';
    else if (o.dni !== v.alumno?.dni) errores.ventaOrigenId = 'La venta anterior debe pertenecer al mismo alumno.';
  }
  if (v.pagoInicial?.conceptoId) {
    const [c] = await tx`SELECT id FROM conceptos_inversion WHERE id = ${v.pagoInicial.conceptoId}`;
    if (!c) errores['pagoInicial.conceptoId'] = 'Concepto no válido.';
  }
  if (v.promotorId) {
    const [p] = await tx`SELECT estado FROM promotores WHERE id = ${v.promotorId}`;
    if (!p) errores.promotorId = 'Promotor no válido.';
    else if (p.estado !== 'activo' && completo) errores.promotorId = 'El promotor está inactivo.';
  }
  if (v.cursoIds?.length) {
    const cursos = await tx`SELECT id, codigo, programa_id FROM cursos WHERE id IN ${tx(v.cursoIds)}`;
    if (cursos.length !== new Set(v.cursoIds).size) errores.cursoIds = 'Hay cursos no válidos.';
    const ajenos = cursos.filter((c) => c.programa_id && v.programaId && c.programa_id !== v.programaId);
    if (ajenos.length) errores.cursoIds = `Los cursos ${ajenos.map((c) => c.codigo).join(', ')} no pertenecen al programa seleccionado.`;
  }
  let modalidad: { genera_cuotas: boolean } | undefined;
  if (v.modalidadId) [modalidad] = (await tx`SELECT genera_cuotas FROM modalidades WHERE id = ${v.modalidadId}`) as any;
  if (completo && modalidad?.genera_cuotas) {
    if (v.montoMensualidad == null) errores.montoMensualidad = 'Ingresa el monto de la mensualidad.';
    if (!v.fechaPrimerPago) errores.fechaPrimerPago = 'Indica la fecha del primer pago mensual.';
  }
  if (Object.keys(errores).length) throw new HttpError(422, 'Revisa los campos marcados.', errores);
  return { generaCuotas: !!modalidad?.genera_cuotas };
}

async function mesesDuracion(tx: Tx, duracionId: number | null | undefined) {
  if (!duracionId) return null;
  const [d] = await tx`SELECT meses FROM duraciones WHERE id = ${duracionId}`;
  return d?.meses ?? null;
}

function filaVenta(v: BorradorInput, cuotas: number | null, total: number) {
  return {
    tipo_venta: v.tipoVenta ?? 'normal',
    venta_origen_id: v.tipoVenta === 'recuperada' ? v.ventaOrigenId ?? null : null,
    programa_anterior: v.tipoVenta === 'recuperada' ? v.programaAnterior ?? null : null,
    motivo_recuperacion: v.tipoVenta === 'recuperada' ? v.motivoRecuperacion ?? null : null,
    descuento: v.tipoVenta === 'recuperada' ? v.descuento ?? null : null,
    tipo_comprobante: v.tipoComprobante ?? null,
    origen_referido_id: v.origenReferidoId ?? null,
    promotor_id: v.promotorId ?? null,
    ciclo_id: v.cicloId ?? null,
    programa_id: v.programaId ?? null,
    certificacion_id: v.certificacionId ?? null,
    modalidad_id: v.modalidadId ?? null,
    duracion_id: v.duracionId ?? null,
    fecha_inicio: v.fechaInicio ?? null,
    promocion_id: v.promocionId ?? null,
    fecha_primer_pago: v.fechaPrimerPago ?? null,
    monto_mensualidad: v.montoMensualidad ?? null,
    numero_cuotas: cuotas,
    monto_total: total,
    se_inscribe_con: v.seInscribeCon ?? null,
    observaciones_economicas: v.observacionesEconomicas ?? null,
    observaciones: v.observaciones ?? null,
  };
}

/** Sincroniza el pago inicial y el cronograma de cuotas pendientes. Las cuotas ya pagadas no se tocan. */
async function sincronizarPagos(tx: Tx, ventaId: number, v: BorradorInput, cuotas: number | null, generaCuotas: boolean, u: UsuarioSesion, completo: boolean) {
  const p = v.pagoInicial ?? {};
  const [inicial] = await tx`SELECT * FROM pagos WHERE venta_id = ${ventaId} AND es_inicial AND estado <> 'anulado'`;
  if (p.conceptoId && p.monto != null) {
    if (p.codigoOperacion) {
      const [dup] = await tx`SELECT v.numero FROM pagos pg JOIN ventas v ON v.id = pg.venta_id
        WHERE pg.codigo_operacion = ${p.codigoOperacion} AND pg.estado <> 'anulado' AND pg.id <> ${inicial?.id ?? 0}`;
      if (dup) throw new HttpError(409, `El código de operación ya está registrado en la venta N.º ${dup.numero}.`,
        { 'pagoInicial.codigoOperacion': `Código ya usado en la venta N.º ${dup.numero}.` });
    }
    const fila = {
      concepto_id: p.conceptoId, monto: p.monto, codigo_operacion: p.codigoOperacion ?? null,
      fecha_deposito: p.fechaDeposito ?? null, fecha_vencimiento: p.fechaDeposito ?? null,
      estado: p.codigoOperacion && p.fechaDeposito ? 'pagado' : 'pendiente',
    };
    if (inicial) await tx`UPDATE pagos SET ${tx(fila)}, actualizado_por = ${u.id}, actualizado_en = now() WHERE id = ${inicial.id}`;
    else await tx`INSERT INTO pagos ${tx({ ...fila, venta_id: ventaId, es_inicial: true, registrado_por: u.id })}`;
  }

  if (!completo) return;
  // Cronograma de cuotas: se regeneran solo las pendientes.
  const [mens] = await tx`SELECT id FROM conceptos_inversion WHERE codigo = 'MENSUALIDAD'`;
  await tx`DELETE FROM pagos WHERE venta_id = ${ventaId} AND NOT es_inicial AND numero_cuota IS NOT NULL AND estado = 'pendiente' AND codigo_operacion IS NULL`;
  if (!generaCuotas || !cuotas || !v.fechaPrimerPago || v.montoMensualidad == null || !mens) return;
  const pagadas = new Set((await tx`SELECT numero_cuota FROM pagos WHERE venta_id = ${ventaId} AND numero_cuota IS NOT NULL AND estado <> 'anulado'`).map((r) => r.numero_cuota));
  const filas = [];
  for (let i = 1; i <= cuotas; i++) {
    if (pagadas.has(i)) continue;
    filas.push({
      venta_id: ventaId, concepto_id: mens.id, numero_cuota: i, monto: v.montoMensualidad,
      fecha_vencimiento: sumarMeses(v.fechaPrimerPago, i - 1), estado: 'pendiente', registrado_por: u.id,
    });
  }
  if (filas.length) await tx`INSERT INTO pagos ${tx(filas)}`;
}

function parsear(data: unknown, modo: ModoGuardado): BorradorInput {
  const r = (modo === 'registrar' ? ventaSchema : borradorSchema).safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  return r.data as BorradorInput;
}

// ---------------------------------------------------------------- crear / actualizar

export async function crearVenta(data: unknown, modo: ModoGuardado, u: UsuarioSesion, ip?: string | null) {
  requirePermiso(u, 'ventas.crear');
  const v = parsear(data, modo);
  if (u.rol === 'vendedor') v.promotorId = u.promotorId!; // el vendedor solo registra a su nombre
  const completo = modo === 'registrar';

  return sql.begin(async (tx) => {
    const { generaCuotas } = await validarCatalogos(tx, v, completo);
    const alumnoId = await upsertAlumno(tx, v.alumno, u, ip);
    const meses = await mesesDuracion(tx, v.duracionId);
    const cuotas = generaCuotas ? (v.numeroCuotas ?? meses) : null;
    const total = calcularTotal(v.pagoInicial?.monto, generaCuotas ? v.montoMensualidad : 0, cuotas);
    const estado: EstadoVenta = completo ? 'registrada' : 'borrador';
    const [venta] = await tx`
      INSERT INTO ventas ${tx({ ...filaVenta(v, cuotas, total), alumno_id: alumnoId, estado, registrado_por: u.id })}
      RETURNING id, numero`;
    if (v.cursoIds?.length) await tx`INSERT INTO venta_cursos ${tx(v.cursoIds.map((c) => ({ venta_id: venta.id, curso_id: c })))}`;
    await sincronizarPagos(tx, venta.id, v, cuotas, generaCuotas, u, completo);
    await auditar({ usuarioId: u.id, accion: completo ? 'crear' : 'crear_borrador', entidad: 'venta', entidadId: venta.id, cambios: { numero: venta.numero, estado }, ip }, tx);
    return { id: venta.id as number, numero: venta.numero as number, estado };
  });
}

export async function actualizarVenta(id: number, data: unknown, modo: ModoGuardado, u: UsuarioSesion, ip?: string | null) {
  requireUsuario(u);
  const v = parsear(data, modo);
  const completo = modo === 'registrar';

  return sql.begin(async (tx) => {
    const [antes] = await tx`SELECT * FROM ventas WHERE id = ${id} FOR UPDATE`;
    if (!antes) throw new HttpError(404, 'Venta no encontrada.');
    verificarEdicion(antes, u);
    if (!completo && antes.estado !== 'borrador') throw new HttpError(409, 'Una venta ya registrada no puede volver a borrador.');
    if (u.rol === 'vendedor') v.promotorId = u.promotorId!;
    const { generaCuotas } = await validarCatalogos(tx, v, completo);
    const alumnoId = await upsertAlumno(tx, v.alumno, u, ip);
    const meses = await mesesDuracion(tx, v.duracionId);
    const cuotas = generaCuotas ? (v.numeroCuotas ?? meses) : null;
    const total = calcularTotal(v.pagoInicial?.monto, generaCuotas ? v.montoMensualidad : 0, cuotas);
    const estado: EstadoVenta = antes.estado === 'borrador' && completo ? 'registrada' : antes.estado;
    const fila = { ...filaVenta(v, cuotas, total), alumno_id: alumnoId, estado };
    await tx`UPDATE ventas SET ${tx(fila)}, actualizado_por = ${u.id}, actualizado_en = now() WHERE id = ${id}`;
    const cursosAntes = (await tx`SELECT curso_id FROM venta_cursos WHERE venta_id = ${id} ORDER BY curso_id`).map((r) => r.curso_id);
    await tx`DELETE FROM venta_cursos WHERE venta_id = ${id}`;
    if (v.cursoIds?.length) await tx`INSERT INTO venta_cursos ${tx(v.cursoIds.map((c) => ({ venta_id: id, curso_id: c })))}`;
    await sincronizarPagos(tx, id, v, cuotas, generaCuotas, u, completo);
    const cambios: Record<string, unknown> = diff(antes, fila);
    const cursosDespues = [...(v.cursoIds ?? [])].sort((a, b) => a - b);
    if (JSON.stringify(cursosAntes) !== JSON.stringify(cursosDespues)) cambios.cursos = { antes: cursosAntes, despues: cursosDespues };
    await auditar({ usuarioId: u.id, accion: 'editar', entidad: 'venta', entidadId: id, cambios, ip }, tx);
    return { id, numero: antes.numero as number, estado };
  });
}

function verificarEdicion(venta: any, u: UsuarioSesion) {
  if (venta.estado === 'anulada') throw new HttpError(409, 'Una venta anulada no se puede editar.');
  if (puede(u, 'ventas.editar_todas')) return;
  if (venta.promotor_id !== u.promotorId && venta.registrado_por !== u.id) throw new HttpError(403, 'Solo puedes editar tus propias ventas.');
  if (!['borrador', 'registrada', 'observada'].includes(venta.estado))
    throw new HttpError(403, 'La venta ya fue enviada a validación; solo Supervisión puede modificarla.');
}

export function puedeEditar(venta: { estado: string; promotor_id: number | null; registrado_por: number }, u: UsuarioSesion) {
  try { verificarEdicion(venta, u); return true; } catch { return false; }
}

// ---------------------------------------------------------------- estados

const TRANSICIONES: Record<EstadoVenta, EstadoVenta[]> = {
  borrador: ['anulada'],
  registrada: ['pendiente_validacion', 'validada', 'observada', 'anulada'],
  pendiente_validacion: ['validada', 'observada', 'anulada'],
  observada: ['pendiente_validacion', 'validada', 'anulada'],
  validada: ['observada', 'anulada'],
  anulada: [],
};

export function transicionesPermitidas(venta: { estado: EstadoVenta; promotor_id: number | null; registrado_por: number }, u: UsuarioSesion): EstadoVenta[] {
  const propia = venta.promotor_id === u.promotorId || venta.registrado_por === u.id;
  return TRANSICIONES[venta.estado].filter((e) => {
    if (e === 'anulada') return puede(u, 'ventas.anular');
    if (e === 'validada' || e === 'observada') return puede(u, 'ventas.validar');
    if (e === 'pendiente_validacion') return puede(u, 'ventas.validar') || propia;
    return false;
  });
}

export async function cambiarEstado(id: number, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requireUsuario(u);
  const r = cambioEstadoSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  const { estado, motivo } = r.data;
  return sql.begin(async (tx) => {
    const [venta] = await tx`SELECT * FROM ventas WHERE id = ${id} FOR UPDATE`;
    if (!venta) throw new HttpError(404, 'Venta no encontrada.');
    const prom = alcancePromotor(u);
    if (prom && venta.promotor_id !== prom) throw new HttpError(403, 'No tienes acceso a esta venta.');
    if (!transicionesPermitidas(venta as any, u).includes(estado))
      throw new HttpError(403, `No puedes cambiar la venta de "${venta.estado}" a "${estado}".`);
    const extra = estado === 'validada' ? tx`, validado_por = ${u.id}, validado_en = now()`
      : estado === 'anulada' ? tx`, anulado_por = ${u.id}, anulado_en = now()` : tx``;
    await tx`UPDATE ventas SET estado = ${estado}, motivo_estado = ${motivo ?? null}, actualizado_por = ${u.id}, actualizado_en = now() ${extra} WHERE id = ${id}`;
    if (estado === 'anulada') {
      await tx`UPDATE pagos SET estado = 'anulado', actualizado_por = ${u.id}, actualizado_en = now(),
        observaciones = concat_ws(' · ', observaciones, 'Anulado con la venta') WHERE venta_id = ${id} AND estado = 'pendiente'`;
    }
    const accion = { anulada: 'anular', validada: 'validar', observada: 'observar', pendiente_validacion: 'enviar_validacion', registrada: 'registrar' }[estado];
    await auditar({ usuarioId: u.id, accion, entidad: 'venta', entidadId: id, cambios: { estado: { antes: venta.estado, despues: estado } }, motivo, ip }, tx);
    return { id, estado };
  });
}

// ---------------------------------------------------------------- consulta

export interface FiltrosVentas {
  q?: string; desde?: string; hasta?: string; promotorId?: number; programaId?: number; cicloId?: number;
  modalidadId?: number; estado?: string; tipo?: string; cursoId?: number; orden?: string; dir?: 'asc' | 'desc'; pagina?: number; porPagina?: number;
}

const ORDENES: Record<string, string> = {
  numero: 'v.numero', fecha: 'v.fecha_registro', alumno: 'a.apellidos', monto: 'v.monto_total', estado: 'v.estado', promotor: 'pr.apellidos',
};

export function whereVentas(f: FiltrosVentas, u: UsuarioSesion) {
  const prom = alcancePromotor(u);
  const q = f.q?.trim();
  let busqueda = sql``;
  if (q) {
    const limpio = q.replace(/^n[.º°o]*\s*/i, '').replace(/[%_]/g, '');
    if (/^\d{8}$/.test(limpio)) busqueda = sql`AND a.dni = ${limpio}`;
    else if (/^\d{1,7}$/.test(limpio)) busqueda = sql`AND (v.numero = ${Number(limpio)} OR a.dni LIKE ${limpio + '%'})`;
    else busqueda = sql`AND (a.apellidos || ' ' || a.nombres ILIKE ${'%' + limpio + '%'} OR a.nombres || ' ' || a.apellidos ILIKE ${'%' + limpio + '%'})`;
  }
  const estados = ['borrador', 'registrada', 'pendiente_validacion', 'validada', 'observada', 'anulada'];
  return sql`
    WHERE TRUE
    ${prom ? sql`AND v.promotor_id = ${prom}` : sql``}
    ${busqueda}
    ${f.desde ? sql`AND v.fecha_registro >= ${f.desde}::date` : sql``}
    ${f.hasta ? sql`AND v.fecha_registro < ${f.hasta}::date + 1` : sql``}
    ${f.promotorId && !prom ? sql`AND v.promotor_id = ${f.promotorId}` : sql``}
    ${f.programaId ? sql`AND v.programa_id = ${f.programaId}` : sql``}
    ${f.cicloId ? sql`AND v.ciclo_id = ${f.cicloId}` : sql``}
    ${f.modalidadId ? sql`AND v.modalidad_id = ${f.modalidadId}` : sql``}
    ${f.cursoId ? sql`AND EXISTS (SELECT 1 FROM venta_cursos x WHERE x.venta_id = v.id AND x.curso_id = ${f.cursoId})` : sql``}
    ${f.estado && estados.includes(f.estado) ? sql`AND v.estado = ${f.estado}` : sql``}
    ${f.tipo === 'normal' || f.tipo === 'recuperada' ? sql`AND v.tipo_venta = ${f.tipo}` : sql``}`;
}

export async function listarVentas(f: FiltrosVentas, u: UsuarioSesion) {
  requireUsuario(u);
  const porPagina = Math.min(Math.max(f.porPagina ?? 20, 1), 10000);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const col = ORDENES[f.orden ?? ''] ?? 'v.numero';
  const dir = f.dir === 'asc' ? 'ASC' : 'DESC';
  const rows = await sql`
    SELECT v.id, v.numero, v.fecha_registro, v.estado, v.monto_total, v.monto_mensualidad, v.tipo_comprobante, v.tipo_venta,
      a.dni, a.apellidos || ', ' || a.nombres AS alumno,
      pr.nombres || ' ' || pr.apellidos AS promotor,
      p.codigo AS programa, m.nombre AS modalidad, c.codigo AS ciclo,
      (SELECT string_agg(cu.codigo, ', ' ORDER BY cu.codigo) FROM venta_cursos vc JOIN cursos cu ON cu.id = vc.curso_id WHERE vc.venta_id = v.id) AS cursos,
      v.promotor_id, v.registrado_por,
      count(*) OVER()::int AS total_filas
    FROM ventas v
    LEFT JOIN alumnos a ON a.id = v.alumno_id
    LEFT JOIN promotores pr ON pr.id = v.promotor_id
    LEFT JOIN programas p ON p.id = v.programa_id
    LEFT JOIN modalidades m ON m.id = v.modalidad_id
    LEFT JOIN ciclos c ON c.id = v.ciclo_id
    ${whereVentas(f, u)}
    ORDER BY ${sql.unsafe(col)} ${sql.unsafe(dir)}, v.numero DESC
    LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`;
  return { rows, total: (rows[0]?.total_filas as number) ?? 0, pagina, porPagina };
}

export async function obtenerVenta(id: number, u: UsuarioSesion) {
  requireUsuario(u);
  const [v] = await sql`
    SELECT v.*,
      a.dni AS alumno_dni, a.apellidos AS alumno_apellidos, a.nombres AS alumno_nombres, a.correo AS alumno_correo,
      a.celular AS alumno_celular, a.telefono_referencia, a.parentesco_referencia, a.ciudad, a.sector, a.profesion,
      a.grado_academico, a.edad, a.direccion,
      pr.nombres || ' ' || pr.apellidos AS promotor, pr.dni AS promotor_dni, pr.codigo AS promotor_codigo,
      o.nombre AS origen_referido, ci.codigo AS ciclo, ci.nombre AS ciclo_nombre,
      p.codigo AS programa, p.nombre AS programa_nombre, ce.codigo AS certificacion, ce.nombre AS certificacion_nombre,
      (SELECT vo.numero FROM ventas vo WHERE vo.id = v.venta_origen_id) AS venta_origen_numero,
      m.nombre AS modalidad, m.genera_cuotas, d.nombre AS duracion, d.meses AS duracion_meses, pm.nombre AS promocion,
      ur.nombre AS registrado_por_nombre, ua.nombre AS actualizado_por_nombre, uv.nombre AS validado_por_nombre, un.nombre AS anulado_por_nombre
    FROM ventas v
    LEFT JOIN alumnos a ON a.id = v.alumno_id
    LEFT JOIN promotores pr ON pr.id = v.promotor_id
    LEFT JOIN origenes_referido o ON o.id = v.origen_referido_id
    LEFT JOIN ciclos ci ON ci.id = v.ciclo_id
    LEFT JOIN programas p ON p.id = v.programa_id
    LEFT JOIN certificaciones ce ON ce.id = v.certificacion_id
    LEFT JOIN modalidades m ON m.id = v.modalidad_id
    LEFT JOIN duraciones d ON d.id = v.duracion_id
    LEFT JOIN promociones pm ON pm.id = v.promocion_id
    LEFT JOIN usuarios ur ON ur.id = v.registrado_por
    LEFT JOIN usuarios ua ON ua.id = v.actualizado_por
    LEFT JOIN usuarios uv ON uv.id = v.validado_por
    LEFT JOIN usuarios un ON un.id = v.anulado_por
    WHERE v.id = ${id}`;
  if (!v) throw new HttpError(404, 'Venta no encontrada.');
  const prom = alcancePromotor(u);
  if (prom && v.promotor_id !== prom) throw new HttpError(403, 'No tienes acceso a esta venta.');
  const cursos = await sql`SELECT cu.id, cu.codigo, cu.nombre FROM venta_cursos vc JOIN cursos cu ON cu.id = vc.curso_id WHERE vc.venta_id = ${id} ORDER BY cu.codigo`;
  const pagos = await sql`
    SELECT pg.*, ci.nombre AS concepto, ci.codigo AS concepto_codigo, ur.nombre AS registrado_por_nombre
    FROM pagos pg JOIN conceptos_inversion ci ON ci.id = pg.concepto_id LEFT JOIN usuarios ur ON ur.id = pg.registrado_por
    WHERE pg.venta_id = ${id}
    ORDER BY pg.es_inicial DESC, pg.numero_cuota NULLS LAST, pg.fecha_vencimiento NULLS LAST, pg.id`;
  const hist = await historial('venta', id);
  return { venta: v, cursos, pagos, historial: hist };
}

/** Convierte la venta guardada al formato del formulario (para editar). */
export function ventaAFormulario(d: Awaited<ReturnType<typeof obtenerVenta>>) {
  const v = d.venta;
  const inicial = d.pagos.find((p) => p.es_inicial && p.estado !== 'anulado');
  return {
    tipoVenta: v.tipo_venta, ventaOrigenId: v.venta_origen_id, programaAnterior: v.programa_anterior, motivoRecuperacion: v.motivo_recuperacion, descuento: v.descuento,
    tipoComprobante: v.tipo_comprobante, origenReferidoId: v.origen_referido_id, promotorId: v.promotor_id, cicloId: v.ciclo_id,
    alumno: {
      id: v.alumno_id, dni: v.alumno_dni, apellidos: v.alumno_apellidos, nombres: v.alumno_nombres, correo: v.alumno_correo,
      celular: v.alumno_celular, telefonoReferencia: v.telefono_referencia, parentescoReferencia: v.parentesco_referencia,
      ciudad: v.ciudad, sector: v.sector, profesion: v.profesion, gradoAcademico: v.grado_academico, edad: v.edad, direccion: v.direccion,
    },
    programaId: v.programa_id, cursoIds: d.cursos.map((c) => c.id), certificacionId: v.certificacion_id, modalidadId: v.modalidad_id,
    duracionId: v.duracion_id, fechaInicio: v.fecha_inicio, promocionId: v.promocion_id, montoMensualidad: v.monto_mensualidad,
    numeroCuotas: v.numero_cuotas, fechaPrimerPago: v.fecha_primer_pago,
    pagoInicial: inicial ? { conceptoId: inicial.concepto_id, monto: inicial.monto, codigoOperacion: inicial.codigo_operacion, fechaDeposito: inicial.fecha_deposito } : {},
    seInscribeCon: v.se_inscribe_con, observacionesEconomicas: v.observaciones_economicas, observaciones: v.observaciones,
  };
}
