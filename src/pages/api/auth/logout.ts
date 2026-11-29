import type { APIRoute } from 'astro';
import { COOKIE_SESION, cerrarSesion } from '../../../server/auth/sesiones';

export const POST: APIRoute = async (ctx) => {
  await cerrarSesion(ctx.locals.token, ctx.locals.usuario?.id ?? null);
  ctx.cookies.delete(COOKIE_SESION, { path: '/' });
  return ctx.redirect('/login?salida=1', 303);
};
