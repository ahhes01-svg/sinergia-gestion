import { endpoint, json, ipDe, idParam } from '../../../../lib/http';
import { actualizarVenta, obtenerVenta } from '../../../../server/services/ventas';

export const GET = endpoint(async (ctx) => json(await obtenerVenta(idParam(ctx.params.id), ctx.locals.usuario!)));

export const PUT = endpoint(async (ctx) => {
  const { modo, datos } = await ctx.request.json();
  return json(await actualizarVenta(idParam(ctx.params.id), datos, modo === 'borrador' ? 'borrador' : 'registrar', ctx.locals.usuario!, ipDe(ctx)));
});
