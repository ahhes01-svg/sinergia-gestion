import { endpoint, json, ipDe, idParam } from '../../../../lib/http';
import { registrarPago } from '../../../../server/services/pagos';

export const POST = endpoint(async (ctx) => json(await registrarPago(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx)), 201));
