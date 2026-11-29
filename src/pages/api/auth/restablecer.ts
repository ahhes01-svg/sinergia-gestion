import { endpoint, json } from '../../../lib/http';
import { restablecerPassword } from '../../../server/auth/sesiones';
import { passwordPolicyError } from '../../../server/auth/password';

export const POST = endpoint(async (ctx) => {
  const { token, password, confirmacion } = await ctx.request.json();
  if (typeof token !== 'string' || typeof password !== 'string') return json({ error: 'Solicitud inválida.' }, 400);
  const e = passwordPolicyError(password);
  if (e) return json({ error: e, detalles: { password: e } }, 422);
  if (password !== confirmacion) return json({ error: 'Las contraseñas no coinciden.', detalles: { confirmacion: 'No coincide.' } }, 422);
  if (!(await restablecerPassword(token, password))) return json({ error: 'El enlace no es válido o ya venció. Solicita uno nuevo.' }, 410);
  return json({ ok: true });
});
