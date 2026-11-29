import { sql, type Db } from '../db/client.ts';

export interface EventoAuditoria {
  usuarioId: number | null;
  accion: string;
  entidad: string;
  entidadId?: number | null;
  cambios?: unknown;
  motivo?: string | null;
  ip?: string | null;
}

export async function auditar(e: EventoAuditoria, db: Db = sql) {
  await db`
    INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, cambios, motivo, ip)
    VALUES (${e.usuarioId}, ${e.accion}, ${e.entidad}, ${e.entidadId ?? null},
            ${e.cambios === undefined ? null : db.json(e.cambios as never)}, ${e.motivo ?? null}, ${e.ip ?? null})`;
}

/** Calcula las diferencias campo a campo entre dos objetos (para el historial). */
export function diff(antes: Record<string, unknown>, despues: Record<string, unknown>) {
  const out: Record<string, { antes: unknown; despues: unknown }> = {};
  for (const k of Object.keys(despues)) {
    const a = antes[k] ?? null;
    const d = despues[k] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(d)) out[k] = { antes: a, despues: d };
  }
  return out;
}

export async function historial(entidad: string, entidadId: number) {
  return sql`
    SELECT a.id, a.accion, a.cambios, a.motivo, a.creado_en, u.nombre AS usuario
    FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
    WHERE a.entidad = ${entidad} AND a.entidad_id = ${entidadId}
    ORDER BY a.creado_en DESC, a.id DESC`;
}

export async function listarAuditoria(f: { desde?: string; hasta?: string; entidad?: string; limite?: number }) {
  return sql`
    SELECT a.id, a.accion, a.entidad, a.entidad_id, a.cambios, a.motivo, a.ip, a.creado_en, u.nombre AS usuario
    FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
    WHERE TRUE
      ${f.entidad ? sql`AND a.entidad = ${f.entidad}` : sql``}
      ${f.desde ? sql`AND a.creado_en >= ${f.desde}::date` : sql``}
      ${f.hasta ? sql`AND a.creado_en < ${f.hasta}::date + 1` : sql``}
    ORDER BY a.creado_en DESC LIMIT ${f.limite ?? 200}`;
}
