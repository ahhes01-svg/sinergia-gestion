import { endpoint, json } from '../../lib/http';
import { cambiarMiPassword } from '../../server/services/usuarios';
import { HttpError } from '../../server/auth/permisos';
export const POST = endpoint(async (ctx) => {
  const { actual, nueva, confirmacion } = await ctx.request.json();
  if (nueva !== confirmacion) throw new HttpError(422, 'Las contraseñas no coinciden.', { confirmacion: 'No coincide.' });
  await cambiarMiPassword(ctx.locals.usuario!, String(actual ?? ''), String(nueva ?? ''));
  return json({ ok: true });
});
