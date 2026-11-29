import { endpoint, json, ipDe } from '../../../lib/http';
import { guardarUsuario } from '../../../server/services/usuarios';
export const POST = endpoint(async (ctx) => json(await guardarUsuario(null, await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx)), 201));
