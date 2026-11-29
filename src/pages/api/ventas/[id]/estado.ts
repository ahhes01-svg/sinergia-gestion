import { endpoint, json, ipDe, idParam } from '../../../../lib/http';
import { cambiarEstado } from '../../../../server/services/ventas';

export const POST = endpoint(async (ctx) => json(await cambiarEstado(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx))));
