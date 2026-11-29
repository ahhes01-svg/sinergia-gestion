import { sql } from '../src/server/db/client.ts';
import type { UsuarioSesion } from '../src/server/auth/permisos.ts';

export const idDe = async (tabla: string, codigo: string): Promise<number> =>
  (await sql`SELECT id FROM ${sql(tabla)} WHERE codigo = ${codigo}`)[0].id;

export async function usuario(rol: 'admin' | 'supervisor' | 'vendedor'): Promise<UsuarioSesion> {
  const [u] = await sql`SELECT * FROM usuarios WHERE rol = ${rol} ORDER BY id LIMIT 1`;
  return { id: u.id, usuario: u.usuario, correo: u.correo, nombre: u.nombre, rol: u.rol, promotorId: u.promotor_id, ultimoAcceso: null };
}

/** Venta N.º 93 del registro físico, en el formato del formulario. */
export async function venta93() {
  return {
    tipoComprobante: 'boleta',
    origenReferidoId: await idDe('origenes_referido', 'COMMUNITY'),
    promotorId: (await sql`SELECT id FROM promotores WHERE dni = '76687963'`)[0].id,
    cicloId: await idDe('ciclos', 'CIC-80'),
    alumno: {
      dni: '71234567', // el registro físico no incluye DNI del alumno: se usa uno de prueba
      apellidos: 'Rojas Quispe', nombres: 'Estelita Lilibeth', correo: 'rojasquispe1996@gmail.com',
      celular: '930824523', telefonoReferencia: '967946635', parentescoReferencia: 'Hermana',
      ciudad: 'Celendín - Cajamarca', sector: 'publico', profesion: 'Obstetra', gradoAcademico: 'Titulado',
      edad: 30, direccion: 'JR. JOSÉ CARLOS MARIÁTEGUI 601',
    },
    programaId: await idDe('programas', 'SA.OBS2'),
    cursoIds: [await idDe('cursos', 'CURSO7'), await idDe('cursos', 'CURSO19')],
    certificacionId: await idDe('certificaciones', 'UNSLG'),
    modalidadId: await idDe('modalidades', 'FINANCIADO'),
    duracionId: await idDe('duraciones', '6M'),
    promocionId: await idDe('promociones', 'PROF_REGULAR'),
    montoMensualidad: 160,
    fechaPrimerPago: '2026-12-13',
    pagoInicial: { conceptoId: await idDe('conceptos_inversion', 'MATRICULA'), monto: 160, codigoOperacion: '710099', fechaDeposito: '2026-11-27' },
    seInscribeCon: 'Sin información',
    observaciones: 'Sin información',
  };
}
