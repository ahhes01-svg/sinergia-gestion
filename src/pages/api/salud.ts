import { sql } from '../../server/db/client';
export const GET = async () => {
  try { await sql`SELECT 1`; return new Response('ok'); } catch { return new Response('db', { status: 503 }); }
};
