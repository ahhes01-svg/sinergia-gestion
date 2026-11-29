import { endpoint, json, ipDe, idParam } from '../../../lib/http';
import { actualizarPago, anularPago } from '../../../server/services/pagos';

export const PUT = endpoint(async (ctx) => json(await actualizarPago(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx))));
export const DELETE = endpoint(async (ctx) => {
  const { motivo } = await ctx.request.json();
  return json(await anularPago(idParam(ctx.params.id), String(motivo ?? ''), ctx.locals.usuario!, ipDe(ctx)));
});
