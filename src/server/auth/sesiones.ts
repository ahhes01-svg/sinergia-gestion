import { createHash, randomBytes } from 'node:crypto';
import { sql } from '../db/client.ts';
import { hashPassword, verifyPassword } from './password.ts';
import type { UsuarioSesion } from './permisos.ts';
import { auditar } from '../services/auditoria.ts';

export const COOKIE_SESION = 'sinergia_sesion';
const HORAS_SESION = 12;
const DIAS_RECORDAR = 30;
const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface ResultadoLogin {
  ok: boolean;
  error?: string;
  rol?: string;
  token?: string;
  expira?: Date;
}

export async function iniciarSesion(
  identificador: string, password: string, recordar: boolean, ip: string | null, userAgent: string | null,
): Promise<ResultadoLogin> {
  const id = identificador.trim().toLowerCase();
  const [u] = await sql`
    SELECT id, rol, password_hash, activo, bloqueado_hasta, intentos_fallidos
    FROM usuarios WHERE lower(usuario) = ${id} OR lower(correo) = ${id}`;
  const generico = 'Usuario o contraseña incorrectos.';
  if (!u) {
    await verifyPassword(password, 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'); // tiempo constante aproximado
    return { ok: false, error: generico };
  }
  if (!u.activo) return { ok: false, error: 'Tu usuario está desactivado. Contacta a Administración.' };
  if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
    return { ok: false, error: `Demasiados intentos fallidos. Intenta de nuevo en unos minutos.` };
  }
  if (!(await verifyPassword(password, u.password_hash))) {
    const intentos = u.intentos_fallidos + 1;
    await sql`
      UPDATE usuarios SET intentos_fallidos = ${intentos >= MAX_INTENTOS ? 0 : intentos},
        bloqueado_hasta = ${intentos >= MAX_INTENTOS ? sql`now() + ${MINUTOS_BLOQUEO + ' minutes'}::interval` : null}
      WHERE id = ${u.id}`;
    await auditar({ usuarioId: u.id, accion: 'login_fallido', entidad: 'usuario', entidadId: u.id, ip });
    return { ok: false, error: generico };
  }
  const token = randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + (recordar ? DIAS_RECORDAR * 86400e3 : HORAS_SESION * 3600e3));
  await sql`INSERT INTO sesiones (id, usuario_id, expira_en, recordar, ip, user_agent)
            VALUES (${sha256(token)}, ${u.id}, ${expira}, ${recordar}, ${ip}, ${userAgent?.slice(0, 400) ?? null})`;
  await sql`UPDATE usuarios SET ultimo_acceso = now(), intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ${u.id}`;
  await sql`DELETE FROM sesiones WHERE expira_en < now()`;
  await auditar({ usuarioId: u.id, accion: 'login', entidad: 'usuario', entidadId: u.id, ip });
  return { ok: true, token, expira, rol: u.rol as string };
}

export async function usuarioDeToken(token: string | undefined): Promise<UsuarioSesion | null> {
  if (!token) return null;
  const [r] = await sql`
    SELECT u.id, u.usuario, u.correo, u.nombre, u.rol, u.promotor_id, u.ultimo_acceso
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.id = ${sha256(token)} AND s.expira_en > now() AND u.activo`;
  if (!r) return null;
  return {
    id: r.id, usuario: r.usuario, correo: r.correo, nombre: r.nombre, rol: r.rol,
    promotorId: r.promotor_id, ultimoAcceso: r.ultimo_acceso?.toISOString?.() ?? null,
  };
}

export async function cerrarSesion(token: string | undefined, usuarioId: number | null) {
  if (!token) return;
  await sql`DELETE FROM sesiones WHERE id = ${sha256(token)}`;
  if (usuarioId) await auditar({ usuarioId, accion: 'logout', entidad: 'usuario', entidadId: usuarioId });
}

export async function cerrarSesionesDeUsuario(usuarioId: number) {
  await sql`DELETE FROM sesiones WHERE usuario_id = ${usuarioId}`;
}

/** Crea un token de recuperación (válido 1 hora). Devuelve el token en claro o null si el correo no existe. */
export async function crearTokenRecuperacion(identificador: string): Promise<{ token: string; correo: string; nombre: string } | null> {
  const id = identificador.trim().toLowerCase();
  const [u] = await sql`SELECT id, correo, nombre FROM usuarios WHERE (lower(usuario) = ${id} OR lower(correo) = ${id}) AND activo`;
  if (!u) return null;
  const token = randomBytes(32).toString('base64url');
  await sql`UPDATE tokens_recuperacion SET usado_en = now() WHERE usuario_id = ${u.id} AND usado_en IS NULL`;
  await sql`INSERT INTO tokens_recuperacion (id, usuario_id, expira_en) VALUES (${sha256(token)}, ${u.id}, now() + interval '1 hour')`;
  await auditar({ usuarioId: u.id, accion: 'recuperacion_solicitada', entidad: 'usuario', entidadId: u.id });
  return { token, correo: u.correo, nombre: u.nombre };
}

export async function restablecerPassword(token: string, nueva: string): Promise<boolean> {
  const [t] = await sql`SELECT usuario_id FROM tokens_recuperacion WHERE id = ${sha256(token)} AND usado_en IS NULL AND expira_en > now()`;
  if (!t) return false;
  const hash = await hashPassword(nueva);
  await sql.begin(async (tx) => {
    await tx`UPDATE usuarios SET password_hash = ${hash}, actualizado_en = now(), intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ${t.usuario_id}`;
    await tx`UPDATE tokens_recuperacion SET usado_en = now() WHERE id = ${sha256(token)}`;
    await tx`DELETE FROM sesiones WHERE usuario_id = ${t.usuario_id}`;
  });
  await auditar({ usuarioId: t.usuario_id, accion: 'password_restablecida', entidad: 'usuario', entidadId: t.usuario_id });
  return true;
}
