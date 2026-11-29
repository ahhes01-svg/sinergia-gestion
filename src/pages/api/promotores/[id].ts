import { endpoint, json, ipDe, idParam } from '../../../lib/http';
import { guardarPromotor } from '../../../server/services/promotores';
export const PUT = endpoint(async (ctx) => json(await guardarPromotor(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx))));
