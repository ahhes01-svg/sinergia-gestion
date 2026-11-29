import type { FiltrosVentas } from '../server/services/ventas';
import { fechaQ, num } from './http';

export function filtrosDesdeUrl(url: URL): FiltrosVentas {
  const q = url.searchParams;
  return {
    q: q.get('q')?.slice(0, 80) || undefined,
    desde: fechaQ(q.get('desde')), hasta: fechaQ(q.get('hasta')),
    promotorId: num(q.get('promotor')), programaId: num(q.get('programa')), cicloId: num(q.get('ciclo')),
    modalidadId: num(q.get('modalidad')), cursoId: num(q.get('curso')), estado: q.get('estado') || undefined, tipo: q.get('tipo') || undefined,
    orden: q.get('orden') || undefined, dir: q.get('dir') === 'asc' ? 'asc' : 'desc',
    pagina: num(q.get('pagina')), porPagina: Math.min(num(q.get('por')) ?? 20, 100),
  };
}
