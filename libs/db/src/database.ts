import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '@vetos/utils';
import pg from 'pg';

// bigint: cents stay far below 2^53. numeric: weights and quantities. date: plain YYYY-MM-DD.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export type Row = Record<string, unknown>;
export type SqlParam =
  string | number | boolean | Date | null | undefined | readonly unknown[] | object;

interface Session {
  mode: 'tenant' | 'privileged';
  tenantId: string | null;
  client?: pg.PoolClient;
  afterCommit?: (() => Promise<unknown>)[];
}

export interface QueryEvent {
  sql: string;
  durationMs: number;
  mode: Session['mode'];
  tenantId: string | null;
}

export interface DatabaseOptions {
  appUrl: string;
  privilegedUrl: string;
  max?: number;
  /** Resolves a password per new connection, e.g. a managed identity token. */
  password?: () => Promise<string>;
  ssl?: boolean;
  onQuery?: (event: QueryEvent) => void;
}

/**
 * The only way to reach PostgreSQL. Work runs inside `asTenant` (RLS-scoped) or `asPrivileged`;
 * a query outside either throws, so forgetting the tenant fails loudly instead of returning rows.
 *
 * The tenant is set with `set_config(..., is_local => true)` inside a transaction. PgBouncer may
 * hand the connection to someone else between transactions, so a session-level SET would leak.
 */
export class Database {
  private readonly als = new AsyncLocalStorage<Session>();
  private readonly appPool: pg.Pool;
  private readonly privilegedPool: pg.Pool;
  onQuery: ((event: QueryEvent) => void) | undefined;

  constructor(options: DatabaseOptions) {
    const shared = {
      max: options.max ?? 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      ...(options.password ? { password: options.password } : {}),
      ...(options.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
    };
    this.appPool = new pg.Pool({ ...shared, connectionString: options.appUrl });
    this.privilegedPool = new pg.Pool({ ...shared, connectionString: options.privilegedUrl });
    this.onQuery = options.onQuery;
    // An idle client dropped by the server must not crash the process; the pool replaces it.
    this.appPool.on('error', () => undefined);
    this.privilegedPool.on('error', () => undefined);
  }

  asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    return this.als.run({ mode: 'tenant', tenantId }, fn);
  }

  asPrivileged<T>(fn: () => Promise<T>): Promise<T> {
    return this.als.run({ mode: 'privileged', tenantId: null }, fn);
  }

  get scope(): { mode: Session['mode']; tenantId: string | null } | null {
    const s = this.als.getStore();
    return s ? { mode: s.mode, tenantId: s.tenantId } : null;
  }

  /** The tenant of the current scope; for INSERT statements that write tenant_id. */
  get tenantId(): string {
    const tenantId = this.als.getStore()?.tenantId;
    if (!tenantId) throw AppError.forbidden('Choose a clinic first.');
    return tenantId;
  }

  /**
   * Runs `fn` in one transaction. Nested calls join the outer transaction. A deadlock or serialization
   * failure rolls everything back and is retried, so `fn` must keep side effects in `afterCommit`.
   */
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    const session = this.require();
    if (session.client) return fn();
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.attempt(session, fn);
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isTransient(error)) throw mapPgError(error);
        await new Promise((r) => setTimeout(r, attempt * 15 + Math.random() * 25));
      }
    }
  }

  private async attempt<T>(session: Session, fn: () => Promise<T>): Promise<T> {
    const client = await this.poolFor(session).connect();
    const afterCommit: (() => Promise<unknown>)[] = [];
    let broken = false;
    let result: T;
    try {
      await client.query('BEGIN');
      if (session.mode === 'tenant') {
        await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
          session.tenantId,
        ]);
      }
      result = await this.als.run({ ...session, client, afterCommit }, fn);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw error;
    } finally {
      client.release(broken);
    }
    for (const hook of afterCommit) await hook();
    return result;
  }

  /**
   * Defers work, such as queueing a job, until the surrounding transaction has committed, so a worker
   * can never look for a row that is not there yet. Outside a transaction it runs at once.
   */
  async afterCommit(hook: () => Promise<unknown>): Promise<void> {
    const session = this.als.getStore();
    if (session?.afterCommit) session.afterCommit.push(hook);
    else await hook();
  }

  async query<T extends object = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const session = this.require();
    if (!session.client) return this.transaction(() => this.query<T>(sql, params));
    const started = performance.now();
    try {
      const result = await session.client.query(sql, params as unknown[]);
      return result.rows as T[];
    } finally {
      this.onQuery?.({
        sql,
        durationMs: performance.now() - started,
        mode: session.mode,
        tenantId: session.tenantId,
      });
    }
  }

  async one<T extends object = Row>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<T | null> {
    return (await this.query<T>(sql, params))[0] ?? null;
  }

  async ping(): Promise<void> {
    await this.appPool.query('SELECT 1');
  }

  get poolStats() {
    const { totalCount, idleCount, waitingCount } = this.appPool;
    return {
      total: totalCount,
      idle: idleCount,
      waiting: waitingCount,
      max: this.appPool.options.max ?? 10,
    };
  }

  async close(): Promise<void> {
    await Promise.all([this.appPool.end(), this.privilegedPool.end()]);
  }

  private poolFor(session: Session): pg.Pool {
    return session.mode === 'tenant' ? this.appPool : this.privilegedPool;
  }

  private require(): Session {
    const session = this.als.getStore();
    if (!session) throw new Error('Database used outside asTenant() or asPrivileged()');
    return session;
  }
}

const MAX_ATTEMPTS = 4;

/** Deadlock and serialization failure: the same work can simply be tried again. */
const isTransient = (error: unknown): boolean =>
  error instanceof Error && ['40P01', '40001'].includes((error as pg.DatabaseError).code ?? '');

const CONSTRAINT_MESSAGES: Record<string, { field: string; message: string }> = {
  appointments_no_vet_overlap: {
    field: 'startTime',
    message: 'This vet already has an appointment at that time.',
  },
  shifts_no_overlap: {
    field: 'startTime',
    message: 'This person already has a shift at that time.',
  },
  users_tenant_email_key: { field: 'email', message: 'Someone with this email already exists.' },
  patients_tenant_microchip_key: {
    field: 'microchip',
    message: 'Another patient already has this microchip number.',
  },
  tenants_slug_key: { field: 'slug', message: 'This web address is already taken.' },
  service_items_code_key: { field: 'code', message: 'This code is already in use.' },
  medical_records_appointment_key: {
    field: 'appointmentId',
    message: 'This appointment already has a medical record.',
  },
};

/** Turns expected constraint violations into field errors; anything else stays an internal error. */
export function mapPgError(error: unknown): unknown {
  if (!(error instanceof Error) || !('code' in error)) return error;
  const { code, constraint } = error as pg.DatabaseError;
  const known = constraint ? CONSTRAINT_MESSAGES[constraint] : undefined;
  if (known && (code === '23505' || code === '23P01')) {
    return AppError.validation(known.message, known.field);
  }
  // Malformed uuid or date text: the caller's mistake, not an outage.
  if (code === '22P02' || code === '22007' || code === '22008') {
    return AppError.validation('One of the values is not valid.');
  }
  if (code === '23503') {
    return AppError.validation('That record no longer exists in this clinic.');
  }
  return error;
}
