import { z } from 'zod';
import { dni, celular, telefono, correo, fecha, idCat, monto, opcional, txt, txtReq, GRADOS_ACADEMICOS } from './comunes.ts';

export const alumnoSchema = z.object({
  id: opcional(z.coerce.number().int().positive()),
  dni,
  apellidos: txtReq(120, 'Ingresa los apellidos del alumno.').transform((s) => s.toUpperCase()),
  nombres: txtReq(120, 'Ingresa los nombres del alumno.').transform((s) => s.toUpperCase()),
  correo: opcional(correo),
  celular,
  telefonoReferencia: opcional(telefono),
  parentescoReferencia: txt(60),
  ciudad: txtReq(120, 'Ingresa la ciudad.'),
  sector: z.enum(['publico', 'privado', 'otros'], { error: 'Selecciona el sector.' }),
  profesion: txt(120),
  gradoAcademico: opcional(z.enum(GRADOS_ACADEMICOS, { error: 'Selecciona un grado académico válido.' })),
  edad: opcional(z.coerce.number().int('Edad inválida.').min(14, 'La edad mínima es 14 años.').max(100, 'Edad inválida.')),
  direccion: txt(255),
}).superRefine((a, ctx) => {
  if (a.telefonoReferencia && !a.parentescoReferencia)
    ctx.addIssue({ code: 'custom', path: ['parentescoReferencia'], message: 'Indica el parentesco o relación del número de referencia.' });
  if (a.telefonoReferencia && a.telefonoReferencia === a.celular)
    ctx.addIssue({ code: 'custom', path: ['telefonoReferencia'], message: 'El número de referencia debe ser distinto al celular del alumno.' });
});

export const pagoInicialSchema = z.object({
  conceptoId: idCat('Selecciona el concepto de inversión.'),
  monto,
  codigoOperacion: opcional(z.string().trim().regex(/^[A-Za-z0-9-]{4,40}$/, 'El código de operación solo admite letras, números y guiones (4 a 40).')),
  fechaDeposito: opcional(fecha),
}).superRefine((p, ctx) => {
  if (p.codigoOperacion && !p.fechaDeposito)
    ctx.addIssue({ code: 'custom', path: ['fechaDeposito'], message: 'Indica la fecha de depósito de la operación.' });
  if (p.fechaDeposito && p.fechaDeposito > new Date(Date.now() + 86400e3).toISOString().slice(0, 10))
    ctx.addIssue({ code: 'custom', path: ['fechaDeposito'], message: 'La fecha de depósito no puede ser futura.' });
});

/** Venta completa (para registrar). */
export const ventaSchema = z.object({
  tipoVenta: z.enum(['normal', 'recuperada'], { error: 'Indica si es una venta normal o recuperada.' }).default('normal'),
  tipoComprobante: z.enum(['boleta', 'factura'], { error: 'Selecciona el tipo de comprobante.' }),
  ventaOrigenId: opcional(z.coerce.number().int().positive()),
  programaAnterior: txt(200),
  motivoRecuperacion: opcional(z.enum(['no_culmino', 'no_pago', 'ambos'], { error: 'Selecciona el motivo.' })),
  descuento: opcional(monto),

  origenReferidoId: idCat('Selecciona el origen del referido.'),
  promotorId: idCat('Selecciona el promotor real.'),
  cicloId: idCat('Selecciona el ciclo.'),
  alumno: alumnoSchema,
  programaId: idCat('Selecciona el programa.'),
  cursoIds: z.array(z.coerce.number().int().positive()).min(1, 'Selecciona al menos un curso.').max(20),
  certificacionId: idCat('Selecciona la certificación.'),
  modalidadId: idCat('Selecciona la modalidad de estudio.'),
  duracionId: idCat('Selecciona la duración.'),
  fechaInicio: opcional(fecha),
  promocionId: idCat('Selecciona el tipo de promoción.'),
  montoMensualidad: opcional(monto),
  numeroCuotas: opcional(z.coerce.number().int().min(1, 'Mínimo 1 cuota.').max(60, 'Máximo 60 cuotas.')),
  fechaPrimerPago: opcional(fecha),
  pagoInicial: pagoInicialSchema,
  seInscribeCon: txt(200),
  observacionesEconomicas: txt(2000),
  observaciones: txt(4000),
}).superRefine((v, ctx) => {
  if (v.tipoVenta !== 'recuperada') return;
  if (!v.motivoRecuperacion) ctx.addIssue({ code: 'custom', path: ['motivoRecuperacion'], message: 'Indica por qué se recupera al alumno.' });
  if (!v.ventaOrigenId && !v.programaAnterior) ctx.addIssue({ code: 'custom', path: ['programaAnterior'], message: 'Selecciona la venta anterior o escribe el diplomado que dejó.' });
  if (v.descuento == null) ctx.addIssue({ code: 'custom', path: ['descuento'], message: 'Indica el descuento otorgado.' });
});

/** Borrador: mismos tipos, pero todo opcional salvo lo mínimo para identificar al alumno. */
export const borradorSchema = z.object({
  tipoVenta: z.enum(['normal', 'recuperada']).default('normal'),
  tipoComprobante: opcional(z.enum(['boleta', 'factura'])),
  ventaOrigenId: opcional(z.coerce.number().int().positive()),
  programaAnterior: txt(200),
  motivoRecuperacion: opcional(z.enum(['no_culmino', 'no_pago', 'ambos'], { error: 'Selecciona el motivo.' })),
  descuento: opcional(monto),

  origenReferidoId: opcional(z.coerce.number().int().positive()),
  promotorId: opcional(z.coerce.number().int().positive()),
  cicloId: opcional(z.coerce.number().int().positive()),
  alumno: z.object({
    id: opcional(z.coerce.number().int().positive()),
    dni,
    apellidos: txtReq(120, 'Para guardar un borrador ingresa al menos DNI, apellidos y nombres.').transform((s) => s.toUpperCase()),
    nombres: txtReq(120, 'Para guardar un borrador ingresa al menos DNI, apellidos y nombres.').transform((s) => s.toUpperCase()),
    correo: opcional(correo), celular: opcional(celular),
    telefonoReferencia: opcional(telefono), parentescoReferencia: txt(60), ciudad: txt(120),
    sector: opcional(z.enum(['publico', 'privado', 'otros'])), profesion: txt(120),
    gradoAcademico: opcional(z.enum(GRADOS_ACADEMICOS)), edad: opcional(z.coerce.number().int().min(14).max(100)),
    direccion: txt(255),
  }),
  programaId: opcional(z.coerce.number().int().positive()),
  cursoIds: z.array(z.coerce.number().int().positive()).max(20).default([]),
  certificacionId: opcional(z.coerce.number().int().positive()),
  modalidadId: opcional(z.coerce.number().int().positive()),
  duracionId: opcional(z.coerce.number().int().positive()),
  fechaInicio: opcional(fecha),
  promocionId: opcional(z.coerce.number().int().positive()),
  montoMensualidad: opcional(monto),
  numeroCuotas: opcional(z.coerce.number().int().min(1).max(60)),
  fechaPrimerPago: opcional(fecha),
  pagoInicial: z.object({
    conceptoId: opcional(z.coerce.number().int().positive()),
    monto: opcional(monto),
    codigoOperacion: opcional(z.string().trim().max(40)),
    fechaDeposito: opcional(fecha),
  }).default({}),
  seInscribeCon: txt(200),
  observacionesEconomicas: txt(2000),
  observaciones: txt(4000),
});

export type VentaInput = z.infer<typeof ventaSchema>;
export type BorradorInput = z.infer<typeof borradorSchema>;
export type AlumnoInput = z.infer<typeof alumnoSchema>;

export const cambioEstadoSchema = z.object({
  estado: z.enum(['pendiente_validacion', 'validada', 'observada', 'anulada', 'registrada']),
  motivo: txt(1000),
}).superRefine((v, ctx) => {
  if ((v.estado === 'anulada' || v.estado === 'observada') && !v.motivo)
    ctx.addIssue({ code: 'custom', path: ['motivo'], message: 'Indica el motivo.' });
});
