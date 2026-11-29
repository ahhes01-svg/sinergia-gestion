import { endpoint, json, ipDe, idParam } from '../../../../lib/http';
import { esCatalogo, guardarCatalogo } from '../../../../server/services/catalogos';
import { HttpError } from '../../../../server/auth/permisos';

export const PUT = endpoint(async (ctx) => {
  const n = ctx.params.nombre;
  if (!n || !esCatalogo(n)) throw new HttpError(404, 'Catálogo no encontrado.');
  return json(await guardarCatalogo(n, idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx)));
});
