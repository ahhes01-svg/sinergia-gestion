import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta la variable de entorno DATABASE_URL');

const globalForDb = globalThis as unknown as { __sinergiaSql?: postgres.Sql };

/** Cliente PostgreSQL. Las consultas con plantillas `sql\`...\`` siempre son parametrizadas. */
export const sql: postgres.Sql =
  globalForDb.__sinergiaSql ??
  postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? (process.env.VERCEL ? 3 : 10)),
    idle_timeout: 20,
    onnotice: () => {},
    ssl: /sslmode=(require|verify)/.test(url) ? 'require' : undefined,
    prepare: !/pooler|pgbouncer/.test(url), // los poolers en modo transacción no admiten sentencias preparadas
    transform: { undefined: null },
    types: {
      // numeric -> number (montos con 2 decimales, seguros en double)
      numeric: { to: 1700, from: [1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      // date -> 'YYYY-MM-DD' (sin desfases de zona horaria)
      date: { to: 1082, from: [1082], serialize: (x: unknown) => String(x), parse: (x: string) => x },
    },
  });

globalForDb.__sinergiaSql = sql;

export type Tx = postgres.TransactionSql;
export type Db = postgres.Sql | postgres.TransactionSql;
