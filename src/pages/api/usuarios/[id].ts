import { endpoint, json, ipDe, idParam } from '../../../lib/http';
import { guardarUsuario, generarEnlaceRestablecimiento } from '../../../server/services/usuarios';
export const PUT = endpoint(async (ctx) => json(await guardarUsuario(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx))));
export const POST = endpoint(async (ctx) => json(await generarEnlaceRestablecimiento(idParam(ctx.params.id), ctx.locals.usuario!, ctx.url.origin)));
