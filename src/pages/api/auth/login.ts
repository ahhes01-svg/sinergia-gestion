import { z } from 'zod';
import { endpoint, json, ipDe } from '../../../lib/http';
import { COOKIE_SESION, iniciarSesion } from '../../../server/auth/sesiones';

const schema = z.object({
  identificador: z.string().trim().min(1, 'Ingresa tu usuario o correo.').max(160),
  password: z.string().min(1, 'Ingresa tu contraseña.').max(200),
  recordar: z.coerce.boolean().default(false),
});

export const POST = endpoint(async (ctx) => {
  const r = schema.safeParse(await ctx.request.json());
  if (!r.success) return json({ error: r.error.issues[0].message }, 422);
  const res = await iniciarSesion(r.data.identificador, r.data.password, r.data.recordar, ipDe(ctx), ctx.request.headers.get('user-agent'));
  if (!res.ok) return json({ error: res.error }, 401);
  ctx.cookies.set(COOKIE_SESION, res.token!, {
    httpOnly: true, sameSite: 'lax', path: '/', secure: ctx.url.protocol === 'https:',
    ...(r.data.recordar ? { expires: res.expira } : {}),
  });
  // El vendedor empieza eligiendo qué tipo de venta va a registrar.
  return json({ ok: true, inicio: res.rol === 'vendedor' ? '/ventas/nueva' : '/' });
});
