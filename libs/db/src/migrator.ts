import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export interface Migration {
  version: string;
  name: string;
  up: string;
  down: string;
  checksum: string;
}

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../migrations');
const LOCK_ID = 7_283_645;

export async function loadMigrations(dir = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.up.sql')).sort();
  return Promise.all(
    files.map(async (file, index) => {
      const match = /^(\d{4})_(.+)\.up\.sql$/.exec(file);
      if (!match?.[1] || !match[2]) throw new Error(`Bad migration file name: ${file}`);
      if (Number(match[1]) !== index + 1) throw new Error(`Migration ${file} is out of sequence`);
      const up = await readFile(path.join(dir, file), 'utf8');
      const down = await readFile(path.join(dir, file.replace('.up.', '.down.')), 'utf8');
      return {
        version: match[1],
        name: match[2],
        up,
        down,
        checksum: createHash('sha256').update(up).digest('hex'),
      };
    }),
  );
}

async function withLock<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    // Two deploys racing must not both migrate.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, name text NOT NULL, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now())`);
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function inTransaction(client: pg.Client, fn: () => Promise<void>): Promise<void> {
  await client.query('BEGIN');
  try {
    await fn();
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function migrate(url: string, dir = MIGRATIONS_DIR): Promise<string[]> {
  const migrations = await loadMigrations(dir);
  return withLock(url, async (client) => {
    const { rows } = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));
    const done: string[] = [];
    for (const m of migrations) {
      const checksum = applied.get(m.version);
      if (checksum && checksum !== m.checksum) {
        throw new Error(`Migration ${m.version}_${m.name} was edited after it was applied`);
      }
      if (checksum) continue;
      await inTransaction(client, async () => {
        await client.query(m.up);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [m.version, m.name, m.checksum],
        );
      });
      done.push(`${m.version}_${m.name}`);
    }
    return done;
  });
}

export async function rollback(url: string, steps = 1, dir = MIGRATIONS_DIR): Promise<string[]> {
  const byVersion = new Map((await loadMigrations(dir)).map((m) => [m.version, m]));
  return withLock(url, async (client) => {
    const { rows } = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT $1',
      [steps],
    );
    const done: string[] = [];
    for (const { version } of rows) {
      const m = byVersion.get(version);
      if (!m) throw new Error(`No down script for migration ${version}`);
      await inTransaction(client, async () => {
        await client.query(m.down);
        await client.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
      });
      done.push(`${m.version}_${m.name}`);
    }
    return done;
  });
}

const quoteIdent = (v: string) => `"${v.replaceAll('"', '""')}"`;
const quoteLiteral = (v: string) => `'${v.replaceAll("'", "''")}'`;

/** Creates the login users for local and CI databases. Azure uses managed identities instead. */
export async function bootstrap(
  adminUrl: string,
  logins: { user: string; password: string; memberOf: 'vetos_app' | 'vetos_privileged' }[],
): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const { user, password, memberOf } of logins) {
      await client.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(memberOf)}) THEN
          CREATE ROLE ${quoteIdent(memberOf)} NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(user)}) THEN
          CREATE ROLE ${quoteIdent(user)} LOGIN;
        END IF;
      END $$`);
      await client.query(
        `ALTER ROLE ${quoteIdent(user)} LOGIN INHERIT PASSWORD ${quoteLiteral(password)}`,
      );
      await client.query(`GRANT ${quoteIdent(memberOf)} TO ${quoteIdent(user)}`);
      // A managed database's admin is not a superuser, so seeding as this role needs membership of it.
      await client.query(`GRANT ${quoteIdent(memberOf)} TO CURRENT_USER`);
    }
  } finally {
    await client.end();
  }
}
