import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { Database } from '../database';
import { bootstrap, migrate } from '../migrator';
import { seed } from '../seeder';

export const ADMIN_URL =
  process.env['TEST_ADMIN_DATABASE_URL'] ?? 'postgres://postgres:postgres@localhost:5432/postgres';

export const TEST_KEY = Buffer.alloc(32, 7).toString('base64');

export const ids = {
  org: '10000000-0000-4000-8000-000000000001',
  bondi: '20000000-0000-4000-8000-000000000001',
  freo: '20000000-0000-4000-8000-000000000002',
  super: '30000000-0000-4000-8000-000000000001',
  michelle: '30000000-0000-4000-8000-000000000002',
  sarah: '31000000-0000-4000-8000-000000000001',
  james: '31000000-0000-4000-8000-000000000002',
  amara: '31000000-0000-4000-8000-000000000003',
  noah: '31000000-0000-4000-8000-000000000004',
  grace: '31000000-0000-4000-8000-000000000005',
  david: '31000000-0000-4000-8000-000000000006',
  elena: '31000000-0000-4000-8000-000000000007',
  raj: '32000000-0000-4000-8000-000000000002',
  davidOwner: '41000000-0000-4000-8000-000000000006',
  elenaOwner: '41000000-0000-4000-8000-000000000007',
  zoeOwner: '42000000-0000-4000-8000-000000000006',
  biscuit: '51000000-0000-4000-8000-000000000001',
  waffles: '51000000-0000-4000-8000-000000000002',
  miso: '51000000-0000-4000-8000-000000000003',
  juniper: '52000000-0000-4000-8000-000000000001',
} as const;

export interface TestDatabase {
  db: Database;
  adminUrl: string;
  appUrl: string;
  privilegedUrl: string;
  drop(): Promise<void>;
}

async function admin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** A migrated throwaway database per suite, so suites run in parallel without sharing state. */
export async function createTestDatabase(o: { seed?: boolean } = {}): Promise<TestDatabase> {
  const name = `vetos_test_${randomBytes(5).toString('hex')}`;
  await admin(`CREATE DATABASE ${name}`);
  const urlFor = (user?: string, password?: string) => {
    const url = new URL(ADMIN_URL);
    url.pathname = `/${name}`;
    if (user) url.username = user;
    if (password) url.password = password;
    return url.toString();
  };
  // Roles are cluster-wide; concurrent suites creating them would collide, so this is serialised.
  const lock = new pg.Client({ connectionString: ADMIN_URL });
  await lock.connect();
  await lock.query('SELECT pg_advisory_lock(991)');
  try {
    await bootstrap(urlFor(), [
      { user: 'vetos_app_login', password: 'app_local', memberOf: 'vetos_app' },
      {
        user: 'vetos_privileged_login',
        password: 'privileged_local',
        memberOf: 'vetos_privileged',
      },
    ]);
    await migrate(urlFor());
  } finally {
    await lock.end();
  }
  if (o.seed !== false) await seed(urlFor(), TEST_KEY);
  const appUrl = urlFor('vetos_app_login', 'app_local');
  const privilegedUrl = urlFor('vetos_privileged_login', 'privileged_local');
  const db = new Database({ appUrl, privilegedUrl, max: 8 });
  return {
    db,
    adminUrl: urlFor(),
    appUrl,
    privilegedUrl,
    async drop() {
      await db.close();
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
