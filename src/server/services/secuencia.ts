import { sql } from '../db/client.ts';
export async function siguienteNumeroVenta(): Promise<number> {
  const [s] = await sql`SELECT last_value, is_called FROM ventas_numero_seq`;
  return Number(s.last_value) + (s.is_called ? 1 : 0);
}
