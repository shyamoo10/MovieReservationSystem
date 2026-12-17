import pg from 'pg';
import { getConfig } from './config.js';

// Keep calendar values in the shapes the API contract uses:
// - date   -> "YYYY-MM-DD" string
// - time   -> "HH:MM" string
// - numeric -> number
pg.types.setTypeParser(1082, (value) => value);
pg.types.setTypeParser(1083, (value) => value.slice(0, 5));
pg.types.setTypeParser(1700, (value) => Number(value));

let pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: getConfig().databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    pool.on('error', (error) => {
      console.error('[db] idle client error', error);
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const current = pool;
    pool = null;
    await current.end();
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params);
}

/**
 * Run `fn` inside one transaction. Commits on success, rolls back on any error.
 */
export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The original error is more useful than a rollback failure.
    }
    throw error;
  } finally {
    client.release();
  }
}

/** True when `error` is a PostgreSQL unique violation (SQLSTATE 23505). */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pgError = error as { code?: string; constraint?: string } | null;
  if (!pgError || pgError.code !== '23505') return false;
  return constraint ? pgError.constraint === constraint : true;
}

/** True when `error` is a PostgreSQL exclusion violation (SQLSTATE 23P01). */
export function isExclusionViolation(error: unknown, constraint?: string): boolean {
  const pgError = error as { code?: string; constraint?: string } | null;
  if (!pgError || pgError.code !== '23P01') return false;
  return constraint ? pgError.constraint === constraint : true;
}
