import { endpoint, json } from '../../../lib/http';
import { crearTokenRecuperacion } from '../../../server/auth/sesiones';
import { correoDisponible, enviarCorreo } from '../../../server/services/correo';

export const POST = endpoint(async (ctx) => {
  const { identificador } = await ctx.request.json();
  if (typeof identificador !== 'string' || !identificador.trim()) return json({ error: 'Ingresa tu usuario o correo.' }, 422);
  const generico = correoDisponible()
    ? 'Si los datos corresponden a un usuario activo, enviamos un enlace de recuperación a su correo. El enlace vence en 1 hora.'
    : 'Solicitud registrada. Administración generará tu enlace de restablecimiento desde el módulo de usuarios.';
  const t = await crearTokenRecuperacion(identificador);
  if (t && correoDisponible()) {
    const enlace = `${ctx.url.origin}/restablecer?token=${t.token}`;
    await enviarCorreo(t.correo, 'Restablecer contraseña · Sinergia Gestión Comercial',
      `Hola ${t.nombre}:\n\nPara crear una nueva contraseña ingresa a:\n${enlace}\n\nEl enlace vence en 1 hora. Si no lo solicitaste, ignora este correo.`);
  }
  return json({ ok: true, mensaje: generico });
});
