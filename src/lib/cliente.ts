// Utilidades del navegador: llamadas a la API, avisos, confirmaciones y errores de formulario.

export interface RespuestaApi<T = any> { ok: boolean; status: number; data: T & { error?: string; detalles?: Record<string, string> | null } }

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<RespuestaApi<T>> {
  try {
    const res = await fetch(url, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    if (res.status === 401) {
      toast('Tu sesión expiró. Redirigiendo al inicio de sesión…', 'error');
      setTimeout(() => (location.href = '/login?next=' + encodeURIComponent(location.pathname)), 1200);
    }
    const data = await res.json().catch(() => ({ error: 'Respuesta inválida del servidor.' }));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'No se pudo conectar con el servidor. Revisa tu conexión.' } as any };
  }
}

const ICON_OK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>';
const ICON_ERR = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>';

export function toast(mensaje: string, tipo: 'ok' | 'error' = 'ok', ms = 4200) {
  let cont = document.querySelector('.toasts');
  if (!cont) { cont = document.createElement('div'); cont.className = 'toasts'; cont.setAttribute('role', 'status'); cont.setAttribute('aria-live', 'polite'); document.body.append(cont); }
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  el.innerHTML = tipo === 'ok' ? ICON_OK : ICON_ERR;
  const span = document.createElement('span');
  span.textContent = mensaje;
  el.append(span);
  cont.append(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, ms);
}

/** Muestra un aviso guardado para después de una redirección. */
export function toastDiferido(mensaje: string) { sessionStorage.setItem('sinergia_toast', mensaje); }
export function mostrarToastDiferido() {
  const m = sessionStorage.getItem('sinergia_toast');
  if (m) { sessionStorage.removeItem('sinergia_toast'); toast(m); }
}

export interface OpcionesConfirmar { titulo: string; mensaje?: string; html?: string; confirmar?: string; peligro?: boolean; motivo?: { etiqueta: string; requerido: boolean } }

/** Diálogo de confirmación accesible. Devuelve null si se cancela; el motivo (o '') si se confirma. */
export function confirmar(o: OpcionesConfirmar): Promise<string | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `
      <form method="dialog">
        <div class="modal-head"><h2></h2></div>
        <div class="modal-body stack"><div class="cm-msg"></div>${o.motivo ? `<div class="field"><label for="cm-motivo"></label><textarea id="cm-motivo" class="input" rows="3"></textarea><span class="error-msg">Este dato es obligatorio.</span></div>` : ''}</div>
        <div class="modal-foot"><button type="button" class="btn" data-cancel>Cancelar</button><button type="submit" class="btn ${o.peligro ? 'btn-danger solid' : 'btn-primary'}" data-ok></button></div>
      </form>`;
    d.querySelector('h2')!.textContent = o.titulo;
    const msg = d.querySelector('.cm-msg')!;
    if (o.html) msg.innerHTML = o.html; else msg.textContent = o.mensaje ?? '';
    d.querySelector('[data-ok]')!.textContent = o.confirmar ?? 'Confirmar';
    if (o.motivo) d.querySelector('label')!.innerHTML = `${o.motivo.etiqueta}${o.motivo.requerido ? ' <span class="req">*</span>' : ''}`;
    document.body.append(d);
    let resultado: string | null = null;
    d.querySelector('[data-cancel]')!.addEventListener('click', () => d.close());
    d.querySelector('form')!.addEventListener('submit', (e) => {
      const ta = d.querySelector<HTMLTextAreaElement>('#cm-motivo');
      if (ta && o.motivo?.requerido && !ta.value.trim()) { e.preventDefault(); ta.closest('.field')!.classList.add('invalid'); ta.focus(); return; }
      resultado = ta ? ta.value.trim() : '';
    });
    d.addEventListener('close', () => { d.remove(); resolve(resultado); });
    d.showModal();
    (d.querySelector('#cm-motivo') as HTMLElement | null)?.focus();
  });
}

export interface OpcionElegir { valor: string; texto: string; estilo?: 'primary' | 'danger' | 'ghost' | '' }
/** Diálogo con varias salidas (p. ej. Seguir editando / Salir sin guardar / Guardar borrador). Devuelve el valor elegido o null. */
export function elegir(o: { titulo: string; mensaje: string; icono?: string; opciones: OpcionElegir[] }): Promise<string | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal modal-aviso';
    d.innerHTML = `<div class="aviso-ic">${o.icono ?? '!'}</div><h2></h2><p class="aviso-msg"></p><div class="aviso-acc"></div>`;
    d.querySelector('h2')!.textContent = o.titulo;
    d.querySelector('.aviso-msg')!.textContent = o.mensaje;
    let res: string | null = null;
    const acc = d.querySelector('.aviso-acc')!;
    for (const op of o.opciones) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${op.estilo === 'primary' ? 'btn-primary' : op.estilo === 'danger' ? 'btn-danger' : op.estilo === 'ghost' ? 'btn-ghost' : ''}`;
      b.textContent = op.texto;
      b.addEventListener('click', () => { res = op.valor; d.close(); });
      acc.append(b);
    }
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); resolve(res); });
    document.body.append(d);
    d.showModal();
    (acc.querySelector('.btn-primary') as HTMLElement | null ?? acc.lastElementChild as HTMLElement)?.focus();
  });
}

/** Pinta errores { 'alumno.dni': 'mensaje' } junto a los campos con data-campo correspondiente. */
export function pintarErrores(raiz: HTMLElement, errores: Record<string, string> | null | undefined) {
  raiz.querySelectorAll('.field.invalid').forEach((f) => f.classList.remove('invalid'));
  raiz.querySelectorAll('[aria-invalid]').forEach((f) => f.removeAttribute('aria-invalid'));
  if (!errores) return null;
  let primero: HTMLElement | null = null;
  for (const [campo, mensaje] of Object.entries(errores)) {
    const field = raiz.querySelector<HTMLElement>(`[data-campo="${CSS.escape(campo)}"]`);
    if (!field) continue;
    field.classList.add('invalid');
    let em = field.querySelector('.error-msg');
    if (!em) { em = document.createElement('span'); em.className = 'error-msg'; field.append(em); }
    em.textContent = mensaje;
    const input = field.querySelector<HTMLElement>('input, select, textarea');
    input?.setAttribute('aria-invalid', 'true');
    primero ??= input ?? field;
  }
  return primero;
}

export function ocupado(btn: HTMLButtonElement | null, si: boolean) {
  if (!btn) return;
  if (si) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
}

/** Formularios simples con data-api: envían JSON y muestran errores. */
export function formularioApi(form: HTMLFormElement, opciones: { metodo?: string; transformar?: (d: Record<string, any>) => any; alGuardar?: (r: any) => void } = {}) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const datos: Record<string, any> = {};
    for (const [k, v] of fd.entries()) datos[k] = v;
    form.querySelectorAll<HTMLInputElement>('input[type=checkbox][name]').forEach((c) => (datos[c.name] = c.checked));
    const btn = form.querySelector<HTMLButtonElement>('[type=submit]');
    ocupado(btn, true);
    const r = await api(form.dataset.api!, { method: opciones.metodo ?? form.dataset.method ?? 'POST', body: opciones.transformar ? opciones.transformar(datos) : datos });
    ocupado(btn, false);
    if (!r.ok) {
      const primero = pintarErrores(form, r.data.detalles);
      toast(r.data.error ?? 'No se pudo guardar.', 'error');
      primero?.focus();
      return;
    }
    pintarErrores(form, null);
    opciones.alGuardar?.(r.data);
  });
}
