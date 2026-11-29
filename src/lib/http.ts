import type { APIContext } from 'astro';
import { HttpError } from '../server/auth/permisos.ts';

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

export function ipDe(ctx: APIContext): string | null {
  const fwd = ctx.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  try { return fwd || ctx.clientAddress || null; } catch { return fwd || null; }
}

/** Envuelve un endpoint: traduce errores de negocio a respuestas JSON y oculta errores internos. */
export function endpoint(fn: (ctx: APIContext) => Promise<Response>) {
  return async (ctx: APIContext) => {
    try {
      return await fn(ctx);
    } catch (e: any) {
      if (e instanceof HttpError) return json({ error: e.message, detalles: e.detalles ?? null }, e.status);
      if (e?.code === '23505') return json({ error: 'El registro ya existe (dato duplicado).' }, 409);
      if (e?.code === '23503') return json({ error: 'Referencia no válida a otro registro.' }, 422);
      if (e instanceof SyntaxError) return json({ error: 'Solicitud con formato inválido.' }, 400);
      console.error('[api]', ctx.request.method, ctx.url.pathname, e);
      return json({ error: 'Ocurrió un error inesperado. Intenta nuevamente.' }, 500);
    }
  };
}

export async function cuerpo(ctx: APIContext): Promise<any> {
  const tipo = ctx.request.headers.get('content-type') ?? '';
  if (tipo.includes('application/json')) return ctx.request.json();
  const fd = await ctx.request.formData();
  return Object.fromEntries(fd.entries());
}

export const idParam = (v: string | undefined) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, 'No encontrado.');
  return n;
};

export const num = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
export const fechaQ = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
