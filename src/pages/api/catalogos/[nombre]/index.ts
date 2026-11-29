import { endpoint, json, ipDe } from '../../../../lib/http';
import { esCatalogo, guardarCatalogo, listarCatalogo } from '../../../../server/services/catalogos';
import { HttpError } from '../../../../server/auth/permisos';

const nombre = (n?: string) => { if (!n || !esCatalogo(n)) throw new HttpError(404, 'Catálogo no encontrado.'); return n; };
export const GET = endpoint(async (ctx) => json(await listarCatalogo(nombre(ctx.params.nombre))));
export const POST = endpoint(async (ctx) => json(await guardarCatalogo(nombre(ctx.params.nombre), null, await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx)), 201));
