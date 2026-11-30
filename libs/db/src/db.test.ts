import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { AppError } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Database,
  bootstrap,
  expandMacros,
  loadMigrations,
  mapPgError,
  migrate,
  rollback,
  seed,
} from './index';

/**
 * Runs against a real PostgreSQL in a throwaway database, so parallel suites never share state.
 * Set TEST_ADMIN_DATABASE_URL to any superuser connection.
 */
const ADMIN =
  process.env['TEST_ADMIN_DATABASE_URL'] ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const dbName = `vetos_db_${randomBytes(4).toString('hex')}`;
const urlFor = (user?: string, password?: string) => {
  const u = new URL(ADMIN);
  u.pathname = `/${dbName}`;
  if (user) u.username = user;
  if (password) u.password = password;
  return u.toString();
};
const KEY = randomBytes(32).toString('base64');
const A = '20000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
const PATIENT_A = '51000000-0000-4000-8000-000000000001';
const PATIENT_B = '52000000-0000-4000-8000-000000000001';

const admin = async (sql: string) => {
  const c = new pg.Client({ connectionString: ADMIN });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
};

let db: Database;
beforeAll(async () => {
  await admin(`CREATE DATABASE ${dbName}`);
  await bootstrap(urlFor(), [
    { user: 'vetos_app_login', password: 'app_local', memberOf: 'vetos_app' },
    { user: 'vetos_privileged_login', password: 'privileged_local', memberOf: 'vetos_privileged' },
  ]);
}, 60_000);
afterAll(async () => {
  await db?.close();
  await admin(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
});

describe('migrations', () => {
  it('are sequential and reversible', async () => {
    const all = await loadMigrations();
    expect(all.map((m) => Number(m.version))).toEqual(all.map((_, i) => i + 1));
    expect(await migrate(urlFor())).toHaveLength(all.length);
    expect(await migrate(urlFor())).toEqual([]);
    expect(await rollback(urlFor(), 1)).toEqual([`${all.at(-1)!.version}_${all.at(-1)!.name}`]);
    expect(await rollback(urlFor(), 99)).toHaveLength(all.length - 1);

    const c = new pg.Client({ connectionString: urlFor() });
    await c.connect();
    const left = await c.query(
      `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`,
    );
    await c.end();
    expect(left.rows.map((r) => r.relname)).toEqual(['schema_migrations']);
    await migrate(urlFor());
  }, 60_000);

  it('each step applies and reverses on its own', async () => {
    const count = (await loadMigrations()).length;
    for (let i = 0; i < count; i += 1) await rollback(urlFor(), 1);
    expect(await migrate(urlFor())).toHaveLength(count);
  }, 60_000);

  it('puts RLS and timestamps on every table', async () => {
    const c = new pg.Client({ connectionString: urlFor() });
    await c.connect();
    const { rows } = await c.query(`
      SELECT c.relname, c.relrowsecurity AND c.relforcerowsecurity AS rls,
        (SELECT count(*) FROM information_schema.columns i WHERE i.table_name = c.relname
          AND i.column_name IN ('created_at', 'updated_at')) AS stamps
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname <> 'schema_migrations'`);
    await c.end();
    expect(rows.length).toBeGreaterThan(25);
    expect(rows.filter((r) => !r.rls || Number(r.stamps) !== 2)).toEqual([]);
  });
});

describe('seed', () => {
  it('expands macros without leaking plain text', () => {
    const out = expandMacros(
      "VALUES ({{enc:o'brien@x.io}}, {{hash:o'brien@x.io}})",
      new FieldCipher(KEY),
    );
    expect(out).not.toContain('brien');
    expect(out).toMatch(/^VALUES \('v1:.+', '[0-9a-f]{64}'\)$/);
  });

  it('loads two clinics with every role', async () => {
    expect(await seed(urlFor(), KEY)).toHaveLength(3);
    db = new Database({
      appUrl: urlFor('vetos_app_login', 'app_local'),
      privilegedUrl: urlFor('vetos_privileged_login', 'privileged_local'),
      max: 8,
    });
    const roles = await db.asPrivileged(() =>
      db.query<{ role: string }>('SELECT DISTINCT role FROM users'),
    );
    expect(roles).toHaveLength(7);
  }, 60_000);

  it('ledger reconciles for every invoice', async () => {
    const bad = await db.asPrivileged(() =>
      db.query(`SELECT i.id FROM invoices i
        LEFT JOIN (SELECT invoice_id, sum(total_cents) s FROM invoice_line_items GROUP BY 1) l ON l.invoice_id = i.id
        LEFT JOIN (SELECT invoice_id, sum(amount_cents) s FROM payments GROUP BY 1) p ON p.invoice_id = i.id
        WHERE l.s <> i.subtotal_cents OR COALESCE(p.s, 0) <> i.paid_cents`),
    );
    expect(bad).toEqual([]);
  });
});

describe('tenant isolation', () => {
  const TABLES = [
    'patients',
    'owners',
    'appointments',
    'medical_records',
    'treatments',
    'lab_results',
    'vaccinations',
    'invoices',
    'invoice_line_items',
    'payments',
    'shifts',
    'messages',
    'message_threads',
    'walk_ins',
    'notifications',
    'staff_profiles',
    'tenant_counters',
  ];

  it.each(TABLES)('%s never crosses tenants', async (table) => {
    for (const tenant of [A, B]) {
      const leaked = await db.asTenant(tenant, () =>
        db.query(`SELECT tenant_id FROM ${table} WHERE tenant_id <> $1`, [tenant]),
      );
      expect(leaked).toEqual([]);
    }
  });

  it('holds under concurrent mixed-tenant load', async () => {
    const results = await Promise.all(
      Array.from({ length: 120 }, (_, i) => {
        const tenant = i % 2 ? A : B;
        return db
          .asTenant(tenant, () =>
            db.query<{ tenant_id: string }>('SELECT DISTINCT tenant_id FROM patients'),
          )
          .then((rows) => rows.length === 1 && rows[0]!.tenant_id === tenant);
      }),
    );
    expect(results.every(Boolean)).toBe(true);
  });

  it('cannot write into another tenant', async () => {
    const insert = (tenantId: string, ownerId: string) =>
      db.asTenant(A, () =>
        db.query(
          `INSERT INTO patients (tenant_id, owner_id, name, species) VALUES ($1, $2, 'X', 'dog')`,
          [tenantId, ownerId],
        ),
      );
    await expect(insert(B, '42000000-0000-4000-8000-000000000006')).rejects.toThrow(
      'row-level security',
    );
    // Own tenant_id, but another tenant's owner: stopped by the composite foreign key.
    await expect(insert(A, '42000000-0000-4000-8000-000000000006')).rejects.toBeInstanceOf(
      AppError,
    );
    const updated = await db.asTenant(A, () =>
      db.query(`UPDATE patients SET name = 'Hacked' WHERE id = $1 RETURNING id`, [PATIENT_B]),
    );
    expect(updated).toEqual([]);
  });

  it('fails closed without a tenant', async () => {
    const c = new pg.Client({ connectionString: urlFor('vetos_app_login', 'app_local') });
    await c.connect();
    expect((await c.query('SELECT * FROM patients')).rows).toEqual([]);
    await expect(c.query('SELECT * FROM user_sessions')).rejects.toThrow('permission denied');
    await c.end();
    await expect(db.query('SELECT 1')).rejects.toThrow('outside asTenant');
  });

  it('does not leak the tenant setting to the next borrower of a connection', async () => {
    await db.asTenant(A, () => db.query('SELECT 1'));
    const c = new pg.Pool({ connectionString: urlFor('vetos_app_login', 'app_local'), max: 1 });
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
    await c.query('COMMIT');
    expect((await c.query('SELECT count(*)::int AS n FROM patients')).rows[0].n).toBe(0);
    await c.end();
  });

  it('request traffic cannot escalate, hard delete or rewrite history', async () => {
    const asA = (sql: string) => db.asTenant(A, () => db.query(sql));
    await expect(asA("UPDATE users SET role = 'super_admin' WHERE role = 'vet'")).rejects.toThrow();
    await expect(asA('DELETE FROM patients')).rejects.toThrow('permission denied');
    await expect(asA('UPDATE payments SET amount_cents = 1')).rejects.toThrow('permission denied');
    await expect(asA("UPDATE audit_logs SET action = 'x'")).rejects.toThrow('permission denied');
    await expect(asA("UPDATE tenants SET status = 'suspended'")).rejects.toThrow(
      'permission denied',
    );
  });

  it('shows assigned staff and group catalogues, but not other clinics’ overrides', async () => {
    const amara = await db.asTenant(B, () =>
      db.one('SELECT id FROM users WHERE id = $1', ['31000000-0000-4000-8000-000000000003']),
    );
    expect(amara).not.toBeNull();
    const codes = await db.asTenant(A, () =>
      db.query("SELECT tenant_id FROM service_items WHERE code = 'CONSULT'"),
    );
    expect(codes).toEqual([{ tenant_id: null }]);
  });

  it('lets the privileged scope see every clinic', async () => {
    const rows = await db.asPrivileged(() => db.query('SELECT DISTINCT tenant_id FROM patients'));
    expect(rows).toHaveLength(2);
  });
});

describe('Database', () => {
  it('rolls back nested work as one unit', async () => {
    const name = `tx-${randomUUID()}`;
    await expect(
      db.asTenant(A, () =>
        db.transaction(async () => {
          await db.transaction(() =>
            db.query('UPDATE patients SET colour = $1 WHERE id = $2', [name, PATIENT_A]),
          );
          throw new Error('abort');
        }),
      ),
    ).rejects.toThrow('abort');
    const row = await db.asTenant(A, () =>
      db.one('SELECT id FROM patients WHERE colour = $1', [name]),
    );
    expect(row).toBeNull();
  });

  it('refuses double bookings even when two requests race', async () => {
    const book = () =>
      db.asTenant(A, () =>
        db.query(
          `INSERT INTO appointments (tenant_id, patient_id, vet_id, start_time, end_time, type)
           VALUES ($1, $2, '31000000-0000-4000-8000-000000000002', '2031-01-01T00:00Z', '2031-01-01T00:30Z', 'consultation')`,
          [A, PATIENT_A],
        ),
      );
    const results = await Promise.allSettled([book(), book(), book()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('retries deadlocks with a clean slate, and gives up eventually', async () => {
    const deadlock = () => Object.assign(new Error('deadlock'), { code: '40P01' });
    let attempts = 0;
    let hooks = 0;
    const run = (failures: number) =>
      db.asTenant(A, () =>
        db.transaction(async () => {
          attempts += 1;
          await db.afterCommit(async () => (hooks += 1));
          if (attempts <= failures) throw deadlock();
          return attempts;
        }),
      );
    expect(await run(2)).toBe(3);
    expect(hooks).toBe(1);
    attempts = 0;
    await expect(run(99)).rejects.toThrow('deadlock');
    expect(attempts).toBe(4);
    let outside = 0;
    await db.afterCommit(async () => (outside += 1));
    expect(outside).toBe(1);
  });

  it('turns a many-way race into conflicts, never into errors', async () => {
    for (let round = 0; round < 5; round += 1) {
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          db.asTenant(A, () =>
            db.query(
              `INSERT INTO appointments (tenant_id, patient_id, vet_id, start_time, end_time, type)
               VALUES ($1, $2, '31000000-0000-4000-8000-000000000002', $3, $3::timestamptz + interval '30 minutes', 'consultation')`,
              [A, PATIENT_A, `2031-02-0${round + 1}T00:00:00Z`],
            ),
          ),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const r of results)
        if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('uses an index for tenant-scoped lookups', async () => {
    const plan = await db.asTenant(A, async () => {
      return db.transaction(async () => {
        await db.query('SET LOCAL enable_seqscan = off');
        return db.query<{ 'QUERY PLAN': string }>(
          `EXPLAIN SELECT * FROM appointments WHERE tenant_id = app.tenant_id()
             AND start_time > now() AND deleted_at IS NULL ORDER BY start_time, id`,
        );
      });
    });
    expect(plan.map((p) => p['QUERY PLAN']).join('\n')).toContain('appointments_tenant_start_idx');
  });

  it('reports queries, scope and pool health', async () => {
    const seen: string[] = [];
    db.onQuery = (e) => seen.push(`${e.mode}:${e.tenantId}`);
    await db.asTenant(A, async () => {
      expect(db.scope).toEqual({ mode: 'tenant', tenantId: A });
      expect(db.tenantId).toBe(A);
      await db.query('SELECT 1');
    });
    db.onQuery = undefined;
    expect(seen).toEqual([`tenant:${A}`]);
    expect(db.scope).toBeNull();
    await db.ping();
    expect(db.poolStats.max).toBe(8);
    await expect(db.asPrivileged(async () => db.tenantId)).rejects.toThrow('Choose a clinic');
  });

  it('maps only known constraint errors', () => {
    const pgError = (code: string, constraint?: string) =>
      Object.assign(new Error('x'), { code, constraint });
    expect(mapPgError(pgError('23505', 'tenants_slug_key'))).toMatchObject({
      validationErrors: [{ field: 'slug', message: 'This web address is already taken.' }],
    });
    const unknown = pgError('23505', 'other');
    expect(mapPgError(unknown)).toBe(unknown);
    expect(mapPgError('plain')).toBe('plain');
    expect(mapPgError(pgError('22P02'))).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('keeps migrations in the documented directory', async () => {
    const dir = path.resolve(import.meta.dirname, '../migrations');
    expect(await readFile(path.join(dir, '0001_foundation.up.sql'), 'utf8')).toContain(
      'app.tenant_id',
    );
  });
});
