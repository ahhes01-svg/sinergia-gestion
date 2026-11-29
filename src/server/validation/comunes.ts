import { z } from 'zod';

const vacioANull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const txt = (max: number) => z.preprocess(vacioANull, z.string().trim().max(max, `Máximo ${max} caracteres.`).nullable().optional());
const txtReq = (max: number, msg: string) => z.string({ error: msg }).trim().min(1, msg).max(max, `Máximo ${max} caracteres.`);

export const dni = z.string({ error: 'Ingresa el DNI.' }).trim().regex(/^\d{8}$/, 'El DNI debe tener exactamente 8 dígitos.');
export const celular = z.string().trim().regex(/^9\d{8}$/, 'El celular debe tener 9 dígitos y empezar con 9.');
export const telefono = z.string().trim().regex(/^(9\d{8}|0?\d{6,8})$/, 'Ingresa un teléfono válido (celular de 9 dígitos o fijo).');
export const correo = z.string().trim().toLowerCase().max(160, 'Correo demasiado largo.').pipe(z.email('Ingresa un correo electrónico válido.'));
export const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.');
export const idCat = (msg: string) => z.coerce.number({ error: msg }).int().positive(msg);
export const monto = z.coerce.number({ error: 'Ingresa un monto válido.' }).min(0, 'El monto no puede ser negativo.').max(999999, 'Monto demasiado alto.')
  .refine((n) => Math.round(n * 100) === n * 100 || Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Máximo 2 decimales.');

export const opcional = <T extends z.ZodTypeAny>(s: T) => z.preprocess(vacioANull, s.nullable().optional());
export { txt, txtReq };

export const GRADOS_ACADEMICOS = ['Estudiante', 'Técnico', 'Bachiller', 'Titulado', 'Magíster', 'Doctor', 'Otro'] as const;
export const SECTORES = { publico: 'Público', privado: 'Privado', otros: 'Otros' } as const;
export const COMPROBANTES = { boleta: 'Boleta', factura: 'Factura' } as const;
export const ESTADOS_VENTA = {
  borrador: 'Borrador',
  registrada: 'Registrada',
  pendiente_validacion: 'Pendiente de validación',
  validada: 'Validada',
  observada: 'Observada',
  anulada: 'Anulada',
} as const;
export const ESTADOS_PAGO = { pendiente: 'Pendiente', pagado: 'Pagado', anulado: 'Anulado' } as const;

/** Convierte un ZodError a { campo: mensaje } con rutas tipo "alumno.dni". */
export function erroresPorCampo(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = i.path.join('.');
    if (!out[k]) out[k] = i.message;
  }
  return out;
}
