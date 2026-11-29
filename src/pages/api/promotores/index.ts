import { endpoint, json, ipDe } from '../../../lib/http';
import { guardarPromotor } from '../../../server/services/promotores';
export const POST = endpoint(async (ctx) => json(await guardarPromotor(null, await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx)), 201));
