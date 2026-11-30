import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from '../src/server/db/client.ts';
import { crearVenta, obtenerVenta, cambiarEstado, listarVentas, actualizarVenta } from '../src/server/services/ventas.ts';
import { HttpError } from '../src/server/auth/permisos.ts';
import { hashPassword } from '../src/server/auth/password.ts';
import { usuario, venta93 } from './helpers.ts';

after(() => sql.end());

test('registra la venta N.º 93 con todos sus campos', async () => {
  const admin = await usuario('admin');
  const r = await crearVenta(await venta93(), 'registrar', admin, '127.0.0.1');
  assert.equal(r.estado, 'registrada');
  const d = await obtenerVenta(r.id, admin);
  const v = d.venta;
  assert.equal(v.numero, 93);
  assert.equal(v.tipo_comprobante, 'boleta');
  assert.equal(v.origen_referido, 'COMMUNITY MANAGER');
  assert.equal(v.promotor, 'CELOMIT HUAMAN');
  assert.equal(v.promotor_dni, '76687963');
  assert.equal(v.ciclo, 'CIC-80');
  assert.equal(v.alumno_apellidos, 'ROJAS QUISPE');
  assert.equal(v.alumno_nombres, 'ESTELITA LILIBETH');
  assert.equal(v.parentesco_referencia, 'Hermana');
  assert.equal(v.sector, 'publico');
  assert.equal(v.edad, 30);
  assert.deepEqual(d.cursos.map((c) => c.codigo), ['CURSO19', 'CURSO7']);
  assert.equal(v.programa, 'SA.OBS2');
  assert.equal(v.certificacion, 'UNSLG');
  assert.equal(v.modalidad, 'FINANCIADO');
  assert.equal(v.duracion, '6 MESES');
  assert.equal(v.promocion, 'PROFESIONAL REGULAR');
  assert.equal(v.monto_mensualidad, 160);
  assert.equal(v.numero_cuotas, 6);
  assert.equal(v.monto_total, 160 + 6 * 160);
  const inicial = d.pagos.find((p) => p.es_inicial)!;
  assert.equal(inicial.codigo_operacion, '710099');
  assert.equal(inicial.fecha_deposito, '2026-11-27');
  assert.equal(inicial.concepto, 'MATRÍCULA');
  assert.equal(inicial.estado, 'pagado');
  const cuotas = d.pagos.filter((p) => p.numero_cuota);
  assert.equal(cuotas.length, 6);
  assert.equal(cuotas[0].fecha_vencimiento, '2026-12-13');
  assert.equal(cuotas[5].fecha_vencimiento, '2027-05-13');
  assert.ok(d.historial.some((h) => h.accion === 'crear'));
});

test('no permite duplicar alumno ni código de operación', async () => {
  const admin = await usuario('admin');
  await assert.rejects(crearVenta(await venta93(), 'registrar', admin), (e: HttpError) => e.status === 409);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM alumnos WHERE dni = '71234567'`;
  assert.equal(n, 1);
});

test('rechaza registros incompletos y acepta borradores', async () => {
  const admin = await usuario('admin');
  const incompleta = { alumno: { dni: '70000001', apellidos: 'Prueba', nombres: 'Borrador' }, pagoInicial: {} };
  await assert.rejects(crearVenta(incompleta, 'registrar', admin), (e: HttpError) => e.status === 422 && !!(e.detalles as any).cicloId);
  const b = await crearVenta(incompleta, 'borrador', admin);
  assert.equal(b.estado, 'borrador');
  await assert.rejects(crearVenta({ alumno: { dni: '12' }, pagoInicial: {} }, 'borrador', admin), (e: HttpError) => e.status === 422);
});

test('el vendedor solo ve y registra sus propias ventas', async () => {
  const admin = await usuario('admin');
  const [otro] = await sql`INSERT INTO promotores (codigo, nombres, apellidos, dni) VALUES ('PRO-T2', 'OTRO', 'PROMOTOR', '40000002')
    ON CONFLICT (dni) DO UPDATE SET codigo = EXCLUDED.codigo RETURNING id`;
  await sql`INSERT INTO usuarios (usuario, correo, nombre, rol, promotor_id, password_hash)
    VALUES ('vend_test', 'vend@test.pe', 'Vendedor Test', 'vendedor', ${otro.id}, ${await hashPassword('x1234567')}) ON CONFLICT DO NOTHING`;
  const vend = await usuario('vendedor');
  const datos = await venta93();
  datos.alumno.dni = '72222222';
  datos.pagoInicial.codigoOperacion = '999001';
  const r = await crearVenta(datos, 'registrar', vend); // intenta a nombre de Celomit
  const d = await obtenerVenta(r.id, vend);
  assert.equal(d.venta.promotor_id, otro.id, 'se fuerza su propio promotor');
  const lista = await listarVentas({}, vend);
  assert.ok(lista.rows.every((x) => x.promotor_id === otro.id));
  const [v93] = await sql`SELECT id FROM ventas WHERE numero = 93`;
  await assert.rejects(obtenerVenta(v93.id, vend), (e: HttpError) => e.status === 403);
  await assert.rejects(cambiarEstado(r.id, { estado: 'validada' }, vend), (e: HttpError) => e.status === 403);
  await cambiarEstado(r.id, { estado: 'pendiente_validacion' }, vend);
  await assert.rejects(actualizarVenta(r.id, datos, 'registrar', vend), (e: HttpError) => e.status === 403);
  await cambiarEstado(r.id, { estado: 'validada' }, admin);
});

test('anular exige motivo y conserva el historial', async () => {
  const admin = await usuario('admin');
  const [v] = await sql`SELECT id FROM ventas WHERE estado = 'borrador' LIMIT 1`;
  await assert.rejects(cambiarEstado(v.id, { estado: 'anulada' }, admin), (e: HttpError) => e.status === 422);
  await cambiarEstado(v.id, { estado: 'anulada', motivo: 'Registro de prueba' }, admin);
  const d = await obtenerVenta(v.id, admin);
  assert.equal(d.venta.estado, 'anulada');
  assert.equal(d.historial[0].motivo, 'Registro de prueba');
});

test('la venta recuperada exige motivo, descuento y una venta anterior del mismo alumno', async () => {
  const admin = await usuario('admin');
  const [orig] = await sql`SELECT v.id, a.dni FROM ventas v JOIN alumnos a ON a.id = v.alumno_id WHERE v.estado <> 'anulada' ORDER BY v.id LIMIT 1`;
  const base = { ...(await venta93()), tipoVenta: 'recuperada' as const, pagoInicial: { conceptoId: (await venta93()).pagoInicial.conceptoId, monto: 120 } };
  await assert.rejects(crearVenta(base, 'registrar', admin), (e: HttpError) => e.status === 422 && 'motivoRecuperacion' in ((e.detalles ?? {}) as object) && 'descuento' in ((e.detalles ?? {}) as object));
  const otro = { ...base, alumno: { ...base.alumno, dni: '40000001' }, ventaOrigenId: orig.id, motivoRecuperacion: 'no_pago' as const, descuento: 100 };
  await assert.rejects(crearVenta(otro, 'registrar', admin), (e: HttpError) => e.status === 422 && 'ventaOrigenId' in ((e.detalles ?? {}) as object));
  const r = await crearVenta({ ...base, alumno: { ...base.alumno, dni: orig.dni }, ventaOrigenId: orig.id, motivoRecuperacion: 'ambos', descuento: 150 }, 'registrar', admin);
  const v = (await obtenerVenta(r.id, admin)).venta;
  assert.equal(v.tipo_venta, 'recuperada');
  assert.equal(v.venta_origen_id, orig.id);
  assert.equal(v.descuento, 150);
  const lista = await listarVentas({ tipo: 'recuperada' }, admin);
  assert.ok(lista.rows.every((x) => x.tipo_venta === 'recuperada') && lista.rows.some((x) => x.id === r.id));
});
