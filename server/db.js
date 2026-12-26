import pg from 'pg';
import { readFile } from 'node:fs/promises';

// BIGINT arrives as a string by default; our sequence numbers stay well inside Number range.
pg.types.setTypeParser(20, Number);

export async function createDb(url) {
  const local = /@(localhost|127\.0\.0\.1)/.test(url);
  const pool = new pg.Pool({ connectionString: url, max: 10, ssl: local ? false : { rejectUnauthorized: true } });
  pool.on('error', (e) => console.error('db pool error', e.message));
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  return pool;
}
