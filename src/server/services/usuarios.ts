import { z } from 'zod';
import { sql } from '../db/client.ts';
import { HttpError, requirePermiso, type UsuarioSesion } from '../auth/permisos.ts';
import { auditar, diff } from './auditoria.ts';
import { hashPassword, passwordPolicyError, verifyPassword } from '../auth/password.ts';
import { cerrarSesionesDeUsuario } from '../auth/sesiones.ts';
import { correo, erroresPorCampo } from '../validation/comunes.ts';

const usuarioSchema = z.object({
  usuario: z.string().trim().toLowerCase().min(3, 'Mínimo 3 caracteres.').max(60).regex(/^[a-z0-9._-]+$/, 'Solo minúsculas, números, punto, guion y guion bajo.'),
  correo,
  nombre: z.string().trim().min(1, 'Ingresa el nombre.').max(160),
  rol: z.enum(['admin', 'supervisor', 'vendedor'], { error: 'Selecciona el rol.' }),
  promotorId: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().positive().nullable()),
  activo: z.coerce.boolean().default(true),
  password: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
}).superRefine((u, ctx) => {
  if (u.rol === 'vendedor' && !u.promotorId) ctx.addIssue({ code: 'custom', path: ['promotorId'], message: 'Un vendedor debe estar vinculado a un promotor.' });
  if (u.password) { const e = passwordPolicyError(u.password); if (e) ctx.addIssue({ code: 'custom', path: ['password'], message: e }); }
});

export async function listarUsuarios(u: UsuarioSesion) {
  requirePermiso(u, 'usuarios.gestionar');
  return sql`SELECT us.id, us.usuario, us.correo, us.nombre, us.rol, us.activo, us.ultimo_acceso, us.creado_en, us.promotor_id,
      p.nombres || ' ' || p.apellidos AS promotor
    FROM usuarios us LEFT JOIN promotores p ON p.id = us.promotor_id ORDER BY us.activo DESC, us.nombre`;
}

export async function guardarUsuario(id: number | null, data: unknown, u: UsuarioSesion, ip?: string | null) {
  requirePermiso(u, 'usuarios.gestionar');
  const r = usuarioSchema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Revisa los campos marcados.', erroresPorCampo(r.error));
  const { password, promotorId, ...rest } = r.data;
  const fila = { ...rest, promotor_id: rest.rol === 'vendedor' ? promotorId : promotorId ?? null };
  const [dup] = await sql`SELECT usuario, correo FROM usuarios WHERE (lower(usuario) = ${fila.usuario} OR lower(correo) = ${fila.correo}) AND id <> ${id ?? 0}`;
  if (dup) throw new HttpError(409, 'El usuario o el correo ya existen.', dup.usuario === fila.usuario ? { usuario: 'Ya existe.' } : { correo: 'Ya existe.' });
  if (id) {
    const [antes] = await sql`SELECT * FROM usuarios WHERE id = ${id}`;
    if (!antes) throw new HttpError(404, 'Usuario no encontrado.');
    if (id === u.id && (!fila.activo || fila.rol !== 'admin')) throw new HttpError(409, 'No puedes desactivar ni quitarte el rol de administrador a ti mismo.');
    const extra = password ? sql`, password_hash = ${await hashPassword(password)}` : sql``;
    const [row] = await sql`UPDATE usuarios SET ${sql(fila)} ${extra}, actualizado_en = now() WHERE id = ${id} RETURNING id`;
    if (password || !fila.activo || antes.rol !== fila.rol) await cerrarSesionesDeUsuario(id);
    await auditar({ usuarioId: u.id, accion: 'editar', entidad: 'usuario', entidadId: id, cambios: { ...diff(antes, fila), ...(password ? { password: 'cambiada' } : {}) }, ip });
    return row;
  }
  if (!password) throw new HttpError(422, 'Define una contraseña inicial.', { password: 'Define una contraseña inicial.' });
  const [row] = await sql`INSERT INTO usuarios ${sql({ ...fila, password_hash: await hashPassword(password) })} RETURNING id`;
  await auditar({ usuarioId: u.id, accion: 'crear', entidad: 'usuario', entidadId: row.id, cambios: fila, ip });
  return row;
}

export async function cambiarMiPassword(u: UsuarioSesion, actual: string, nueva: string) {
  const [row] = await sql`SELECT password_hash FROM usuarios WHERE id = ${u.id}`;
  if (!(await verifyPassword(actual, row.password_hash))) throw new HttpError(422, 'La contraseña actual no es correcta.', { actual: 'Contraseña incorrecta.' });
  const e = passwordPolicyError(nueva);
  if (e) throw new HttpError(422, e, { nueva: e });
  await sql`UPDATE usuarios SET password_hash = ${await hashPassword(nueva)}, actualizado_en = now() WHERE id = ${u.id}`;
  await auditar({ usuarioId: u.id, accion: 'cambiar_password', entidad: 'usuario', entidadId: u.id });
}

/** Genera un enlace de restablecimiento para que Administración lo entregue al usuario (válido 1 hora). */
export async function generarEnlaceRestablecimiento(id: number, u: UsuarioSesion, origen: string) {
  requirePermiso(u, 'usuarios.gestionar');
  const [row] = await sql`SELECT usuario FROM usuarios WHERE id = ${id} AND activo`;
  if (!row) throw new HttpError(404, 'Usuario no encontrado o inactivo.');
  const { crearTokenRecuperacion } = await import('../auth/sesiones.ts');
  const t = await crearTokenRecuperacion(row.usuario);
  await auditar({ usuarioId: u.id, accion: 'generar_enlace_password', entidad: 'usuario', entidadId: id });
  return { enlace: `${origen}/restablecer?token=${t!.token}` };
}
