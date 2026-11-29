import { defineMiddleware } from 'astro:middleware';
import { COOKIE_SESION, usuarioDeToken } from './server/auth/sesiones.ts';

const PUBLICAS = ['/login', '/recuperar', '/restablecer', '/api/auth/login', '/api/auth/recuperar', '/api/auth/restablecer', '/api/salud'];

function cabecerasSeguridad(res: Response) {
  const h = res.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'same-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  h.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'");
  if (!h.has('Cache-Control') && h.get('Content-Type')?.includes('text/html')) h.set('Cache-Control', 'no-store');
  return res;
}

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname } = ctx.url;
  if (pathname.startsWith('/_astro/') || pathname.startsWith('/favicon')) return next();

  const esApi = pathname.startsWith('/api/');
  // Protección CSRF adicional para la API: el origen debe coincidir.
  if (esApi && !['GET', 'HEAD', 'OPTIONS'].includes(ctx.request.method)) {
    const origin = ctx.request.headers.get('origin');
    if (origin && origin !== ctx.url.origin) {
      return new Response(JSON.stringify({ error: 'Origen no permitido.' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    }
  }

  const token = ctx.cookies.get(COOKIE_SESION)?.value;
  ctx.locals.token = token;
  ctx.locals.usuario = await usuarioDeToken(token);

  const publica = PUBLICAS.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (!ctx.locals.usuario && !publica) {
    if (token) ctx.cookies.delete(COOKIE_SESION, { path: '/' });
    if (esApi) return new Response(JSON.stringify({ error: 'Tu sesión ha expirado. Vuelve a iniciar sesión.' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    const destino = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + ctx.url.search)}`;
    return ctx.redirect(`/login${destino}`);
  }
  if (ctx.locals.usuario && pathname === '/login') return ctx.redirect('/');
  return cabecerasSeguridad(await next());
});
