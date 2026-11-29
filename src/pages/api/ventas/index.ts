import { endpoint, json, ipDe } from '../../../lib/http';
import { crearVenta, listarVentas } from '../../../server/services/ventas';
import { filtrosDesdeUrl } from '../../../lib/filtros';

export const GET = endpoint(async (ctx) => json(await listarVentas(filtrosDesdeUrl(ctx.url), ctx.locals.usuario!)));

export const POST = endpoint(async (ctx) => {
  const { modo, datos } = await ctx.request.json();
  const r = await crearVenta(datos, modo === 'borrador' ? 'borrador' : 'registrar', ctx.locals.usuario!, ipDe(ctx));
  return json(r, 201);
});
