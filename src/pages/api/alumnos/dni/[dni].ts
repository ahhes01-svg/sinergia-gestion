import { endpoint, json } from '../../../../lib/http';
import { buscarPorDni } from '../../../../server/services/alumnos';

export const GET = endpoint(async (ctx) => json({ alumno: await buscarPorDni(String(ctx.params.dni), ctx.locals.usuario!) }));
