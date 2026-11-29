import { endpoint, json, ipDe, idParam } from '../../../lib/http';
import { actualizarAlumno } from '../../../server/services/alumnos';

export const PUT = endpoint(async (ctx) => json(await actualizarAlumno(idParam(ctx.params.id), await ctx.request.json(), ctx.locals.usuario!, ipDe(ctx))));
