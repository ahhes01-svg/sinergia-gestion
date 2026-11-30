const ZONA = 'America/Lima';

export const soles = (n: unknown) =>
  n == null || n === '' ? '—' : 'S/ ' + new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));

export const entero = (n: unknown) => new Intl.NumberFormat('es-PE').format(Number(n ?? 0));

function aDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  const s = String(v);
  return new Date(s.length === 10 ? s + 'T12:00:00-05:00' : s);
}

export const fecha = (v: unknown) => {
  const d = aDate(v);
  return d ? new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : '—';
};
export const fechaHora = (v: unknown) => {
  const d = aDate(v);
  return d ? new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(d).replace(',', ' ·') : '—';
};
export const fechaLarga = (v: unknown) => {
  const d = aDate(v);
  return d ? new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: 'numeric', month: 'long', year: 'numeric' }).format(d) : '—';
};
export const hoyIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date());
export const iniciales = (nombre: string) => nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
export const mesCorto = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('es-PE', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15))).replace('.', '') + (m === 1 ? ` ${String(y).slice(2)}` : '');
};
/** "CELOMIT HUAMAN" → "Celomit Huaman": se lee mejor en tablas y no parte la línea. */
export const nombrePropio = (s: unknown) =>
  s == null ? '' : String(s).toLocaleLowerCase('es-PE').replace(/(^|[\s\-'])(\p{L})/gu, (_, sep, l) => sep + l.toLocaleUpperCase('es-PE'));
