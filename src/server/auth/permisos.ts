export type Rol = 'admin' | 'supervisor' | 'vendedor';

export interface UsuarioSesion {
  id: number;
  usuario: string;
  correo: string;
  nombre: string;
  rol: Rol;
  promotorId: number | null;
  ultimoAcceso: string | null;
}

export const PERMISOS = {
  'ventas.crear': ['admin', 'supervisor', 'vendedor'],
  'ventas.ver_todas': ['admin', 'supervisor'],
  'ventas.editar_todas': ['admin', 'supervisor'],
  'ventas.validar': ['admin', 'supervisor'],
  'ventas.anular': ['admin', 'supervisor'],
  'pagos.gestionar': ['admin', 'supervisor'],
  'alumnos.ver_todos': ['admin', 'supervisor'],
  'promotores.gestionar': ['admin'],
  'promotores.ver_todos': ['admin', 'supervisor'],
  'catalogos.gestionar': ['admin'],
  'usuarios.gestionar': ['admin'],
  'reportes.generales': ['admin', 'supervisor'],
  'auditoria.ver': ['admin', 'supervisor'],
} as const satisfies Record<string, readonly Rol[]>;

export type Permiso = keyof typeof PERMISOS;

export class HttpError extends Error {
  status: number;
  detalles?: unknown;
  constructor(status: number, message: string, detalles?: unknown) {
    super(message);
    this.status = status;
    this.detalles = detalles;
  }
}

export function puede(u: UsuarioSesion | null | undefined, p: Permiso): boolean {
  return !!u && (PERMISOS[p] as readonly Rol[]).includes(u.rol);
}

export function requireUsuario(u: UsuarioSesion | null | undefined): UsuarioSesion {
  if (!u) throw new HttpError(401, 'Tu sesión ha expirado. Vuelve a iniciar sesión.');
  return u;
}

export function requirePermiso(u: UsuarioSesion | null | undefined, p: Permiso): UsuarioSesion {
  const user = requireUsuario(u);
  if (!puede(user, p)) throw new HttpError(403, 'No tienes permiso para realizar esta acción.');
  return user;
}

/** Para vendedores devuelve su promotor_id (filtro obligatorio); para el resto, null (sin filtro). */
export function alcancePromotor(u: UsuarioSesion): number | null {
  if (u.rol === 'vendedor') {
    if (!u.promotorId) throw new HttpError(403, 'Tu usuario no está vinculado a un promotor.');
    return u.promotorId;
  }
  return null;
}

export const ROL_ETIQUETA: Record<Rol, string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  vendedor: 'Vendedor / Promotor',
};
