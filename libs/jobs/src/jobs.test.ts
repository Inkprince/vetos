import { randomBytes } from 'node:crypto';
import { type TestDatabase, TEST_KEY, createTestDatabase, ids } from '@vetos/db/testing';
import { FieldCipher, JsonLogger } from '@vetos/utils/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BullJobQueue,
  JOBS,
  JOB_NAMES,
  type ProcessorDeps,
  RecordingJobQueue,
  SCHEDULES,
  backoffDelay,
  contentMatchesType,
  createNotifications,
  createProcessors,
  handleExhausted,
  invoicePdf,
  patientRecordPdf,
  recordDeadLetter,
  reportPdf,
  runJob,
  startWorkers,
  withTimeout,
} from './index';

const REDIS = process.env['TEST_REDIS_URL'] ?? 'redis://localhost:6379';
const connection = () => ({ url: REDIS, maxRetriesPerRequest: null });

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(() => t?.drop());

const files = { quarantine: new Map<string, Buffer>(), clean: new Map<string, Buffer>() };
const makeDeps = (over: { clock?: ProcessorDeps['clock']; crm?: null } = {}) => {
  const queue = new RecordingJobQueue();
  const deps = {
    db: t.db,
    queue,
    email: { send: vi.fn().mockResolvedValue(undefined) },
    sms: { send: vi.fn().mockResolvedValue(undefined) },
    storage: {
      signUpload: vi.fn(),
      signDownload: vi.fn(),
      write: vi.fn(),
      read: async (a: 'quarantine' | 'clean', k: string) => files[a].get(k)!,
      exists: async (a: 'quarantine' | 'clean', k: string) => files[a].has(k),
      remove: vi.fn(async (k: string) => void files.clean.delete(k)),
      promote: vi.fn(async (k: string) => {
        files.clean.set(k, files.quarantine.get(k)!);
        files.quarantine.delete(k);
      }),
      discard: vi.fn(async (k: string) => void files.quarantine.delete(k)),
    },
    scanner: { scan: vi.fn().mockResolvedValue({ clean: true }) },
    crm: over.crm === null ? null : { upsertContact: vi.fn().mockResolvedValue('sf-1') },
    invoices: {
      generateForAppointment: vi.fn().mockResolvedValue({ id: 'i' }),
      markForReview: vi.fn(),
    },
    reports: {
      build: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn().mockResolvedValue(undefined),
    },
    cipher: new FieldCipher(TEST_KEY),
    logger: new JsonLogger({ service: 'test', write: () => undefined }),
    clock: over.clock ?? (() => new Date()),
    portalUrl: 'https://portal.test',
    webUrl: 'https://web.test',
  } satisfies ProcessorDeps;
  return { ...deps, p: createProcessors(deps) };
};
let d: ReturnType<typeof makeDeps>;
beforeEach(() => {
  d = makeDeps();
});

const inBondi = <T extends object>(sql: string, params: any[] = []) =>
  t.db.asTenant(ids.bondi, () => t.db.query<T>(sql, params));

describe('definitions', () => {
  it('bounds every job', () => {
    for (const name of JOB_NAMES) {
      expect(JOBS[name].attempts).toBeGreaterThan(0);
      expect(JOBS[name].timeoutMs).toBeGreaterThan(0);
    }
    for (const s of SCHEDULES) expect(JOB_NAMES).toContain(s.name);
  });

  it('backs off exponentially with bounded jitter', () => {
    const def = JOBS['notification.deliver'];
    expect([1, 2, 3, 9].map((n) => backoffDelay(def, n, () => 0))).toEqual([
      60_000, 300_000, 900_000, 900_000,
    ]);
    expect(backoffDelay(def, 1, () => 1)).toBe(72_000);
    expect(backoffDelay({ backoffMs: [] }, 1)).toBe(0);
  });

  it('rejects payloads that carry anything but ids', async () => {
    const q = new RecordingJobQueue();
    await expect(
      q.enqueue('invoice.generate', { tenantId: 'x', appointmentId: 'y' }),
    ).rejects.toThrow();
  });
});

describe('reminders', () => {
  const start = new Date(Date.now() + 23.5 * 3_600_000);
  let appointmentId: string;
  beforeAll(async () => {
    const [row] = await inBondi<{ id: string }>(
      `INSERT INTO appointments (tenant_id, patient_id, vet_id, start_time, end_time, type, created_at)
       VALUES ($1, $2, $3, $4, $4::timestamptz + interval '10 minutes', 'consultation', now() - interval '5 days')
       RETURNING id`,
      [ids.bondi, ids.biscuit, ids.michelle, start],
    );
    appointmentId = row!.id;
  });

  it('sends one reminder per channel however often the scan runs', async () => {
    await d.p['reminders.scan24h']({});
    await d.p['reminders.scan24h']({});
    const rows = await inBondi<{ channel: string }>(
      `SELECT channel FROM notifications WHERE dedupe_key LIKE $1 ORDER BY channel`,
      [`reminder24h:${appointmentId}%`],
    );
    expect(rows.map((r) => r.channel)).toEqual(['email', 'sms']);
    expect(d.queue.named('notification.deliver')).toHaveLength(2);
  });

  it('reminds again after a reschedule', async () => {
    await inBondi(
      `UPDATE appointments SET start_time = start_time - interval '30 minutes', end_time = end_time - interval '30 minutes' WHERE id = $1`,
      [appointmentId],
    );
    await d.p['reminders.scan24h']({});
    expect(d.queue.named('notification.deliver')).toHaveLength(2);
  });

  it('does not remind about a visit an hour away that is still a day off, or one just booked', async () => {
    await d.p['reminders.scan1h']({});
    expect(
      await inBondi(`SELECT 1 FROM notifications WHERE dedupe_key LIKE 'reminder1h:%'`),
    ).toEqual([]);
  });

  it('reminds an hour ahead and honours the clinic switch', async () => {
    const soon = () => new Date(start.getTime() - 30 * 60_000 - 40 * 60_000);
    await inBondi(`UPDATE tenants SET tenant_config = '{"reminders1h": false}' WHERE id = $1`, [
      ids.bondi,
    ]);
    await makeDeps({ clock: soon }).p['reminders.scan1h']({});
    expect(
      await inBondi(`SELECT 1 FROM notifications WHERE dedupe_key LIKE 'reminder1h:%'`),
    ).toEqual([]);
    await inBondi(`UPDATE tenants SET tenant_config = '{}' WHERE id = $1`, [ids.bondi]);
    await makeDeps({ clock: soon }).p['reminders.scan1h']({});
    expect(
      await inBondi(
        `SELECT 1 FROM notifications WHERE dedupe_key LIKE 'reminder1h:${appointmentId}%'`,
      ),
    ).toHaveLength(1);
  });

  it('sweeps notifications whose job was lost', async () => {
    await inBondi(
      `INSERT INTO notifications (tenant_id, user_id, type, channel, status, dedupe_key, created_at)
       VALUES ($1, $2, 'payment_received', 'email', 'pending', 'lost', now() - interval '1 hour')`,
      [ids.bondi, ids.david],
    );
    await d.p['reminders.scan1h']({});
    expect(d.queue.named('notification.deliver').length).toBeGreaterThan(0);
  });
});

describe('notification preferences', () => {
  it('replaces the default channels, including with none', async () => {
    await inBondi(
      `INSERT INTO notification_preferences (tenant_id, user_id, type, channels) VALUES
        ($1, $2, 'payment_received', '{sms}'), ($1, $2, 'invoice_issued', '{}')`,
      [ids.bondi, ids.elena],
    );
    const send = (type: 'payment_received' | 'invoice_issued', dedupeKey: string) =>
      t.db.asTenant(ids.bondi, () =>
        createNotifications(t.db, d.queue, [
          { userId: ids.elena, type, title: 't', body: 'b', dedupeKey },
        ]),
      );
    expect(await send('payment_received', 'p1')).toBe(1);
    expect(await send('invoice_issued', 'p2')).toBe(0);
    expect(await t.db.asTenant(ids.bondi, () => createNotifications(t.db, d.queue, []))).toBe(0);
  });

  it('queues nothing when the surrounding transaction rolls back', async () => {
    await expect(
      t.db.asTenant(ids.bondi, () =>
        t.db.transaction(async () => {
          await createNotifications(t.db, d.queue, [
            {
              userId: ids.david,
              type: 'invoice_issued',
              title: 't',
              body: 'b',
              dedupeKey: 'rolled-back',
            },
          ]);
          throw new Error('abort');
        }),
      ),
    ).rejects.toThrow('abort');
    expect(d.queue.jobs).toEqual([]);
  });
});

describe('delivery', () => {
  const insert = async (channel: string, userId: string = ids.david) => {
    const [row] = await inBondi<{ id: string }>(
      `INSERT INTO notifications (tenant_id, user_id, type, channel, payload, dedupe_key)
       VALUES ($1, $2, 'invoice_issued', $3, '{"title": "Hi <b>", "body": "A & B", "link": "/invoices"}', gen_random_uuid()::text) RETURNING id`,
      [ids.bondi, userId, channel],
    );
    return row!.id;
  };
  const statusOf = async (id: string) =>
    (await inBondi<{ status: string }>('SELECT status FROM notifications WHERE id = $1', [id]))[0]!
      .status;

  it('decrypts the address, escapes HTML and delivers exactly once', async () => {
    const id = await insert('email');
    await d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: id });
    await d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: id });
    expect(d.email.send).toHaveBeenCalledTimes(1);
    expect(d.email.send.mock.calls[0]).toEqual([
      expect.objectContaining({
        to: 'david@vetos.local',
        html: expect.stringContaining('A &amp; B'),
      }),
      id,
    ]);
    expect(await statusOf(id)).toBe('sent');
  });

  it('links each audience to its own app', async () => {
    for (const [user, host] of [
      [ids.david, 'https://portal.test/invoices'],
      [ids.sarah, 'https://web.test/invoices'],
    ] as const) {
      const id = await insert('email', user);
      await d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: id });
      expect(d.email.send).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: expect.stringContaining(host) }),
        id,
      );
    }
  });

  it('texts the owner and skips staff without a phone', async () => {
    const a = await insert('sms');
    const b = await insert('sms', ids.sarah);
    await d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: a });
    await d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: b });
    expect(d.sms.send).toHaveBeenCalledWith('+61400555010', 'A & B', a);
    expect([await statusOf(a), await statusOf(b)]).toEqual(['sent', 'skipped']);
  });

  it('stays pending when the provider fails, then is marked failed once retries run out', async () => {
    d.email.send.mockRejectedValue(new Error('provider down'));
    const id = await insert('email');
    await expect(
      d.p['notification.deliver']({ tenantId: ids.bondi, notificationId: id }),
    ).rejects.toThrow('provider down');
    expect(await statusOf(id)).toBe('pending');
    await handleExhausted(d, 'notification.deliver', { tenantId: ids.bondi, notificationId: id });
    expect(await statusOf(id)).toBe('failed');
    expect(
      await inBondi(`SELECT 1 FROM notifications WHERE dedupe_key LIKE $1 AND user_id = $2`, [
        `dead:${id}%`,
        ids.sarah,
      ]),
    ).toHaveLength(2);
  });

  it('cannot deliver another clinic’s notification', async () => {
    const id = await insert('email');
    await d.p['notification.deliver']({ tenantId: ids.freo, notificationId: id });
    expect(d.email.send).not.toHaveBeenCalled();
  });
});

describe('vaccination alerts', () => {
  it('alerts once per due date and skips boosters already given', async () => {
    await inBondi(`DELETE FROM notifications WHERE type = 'vaccination_due'`);
    await d.p['vaccinations.scan']({});
    const first = await inBondi(`SELECT 1 FROM notifications WHERE type = 'vaccination_due'`);
    expect(first.length).toBeGreaterThan(0);
    await d.p['vaccinations.scan']({});
    expect(
      await inBondi(`SELECT 1 FROM notifications WHERE type = 'vaccination_due'`),
    ).toHaveLength(first.length);
  });
});

describe('overdue invoices', () => {
  it('flips status once and tells the owner', async () => {
    await inBondi(
      `INSERT INTO invoices (tenant_id, number, owner_id, subtotal_cents, total_cents, issued_on, due_date)
       VALUES ($1, 'T-OVERDUE', $2, 1000, 1000, '2020-01-01', '2020-01-15')`,
      [ids.bondi, ids.davidOwner],
    );
    await d.p['invoices.scanOverdue']({});
    const [inv] = await inBondi<{ status: string }>(
      `SELECT status FROM invoices WHERE number = 'T-OVERDUE'`,
    );
    expect(inv!.status).toBe('overdue');
    const count = d.queue.jobs.length;
    await d.p['invoices.scanOverdue']({});
    expect(d.queue.jobs).toHaveLength(count);
  });
});

describe('reconciliation', () => {
  it('queues each clinic once after its own closing time', async () => {
    // Monday 18:30 in Sydney is 15:30 in Perth: only Bondi has closed.
    const deps = makeDeps({ clock: () => new Date('2026-11-30T07:30:00Z') });
    await deps.p['reconciliation.scan']({});
    await deps.p['reconciliation.scan']({});
    expect(deps.queue.named('reconciliation.run').map((j) => j.payload)).toEqual([
      { tenantId: ids.bondi, businessDate: '2026-11-30' },
    ]);
    const sunday = makeDeps({ clock: () => new Date('2026-11-29T12:00:00Z') });
    await sunday.p['reconciliation.scan']({});
    expect(sunday.queue.jobs).toEqual([]);
  });

  it('is idempotent and adds up', async () => {
    const [day] = await inBondi<{ d: string }>(
      `SELECT (received_at AT TIME ZONE 'Australia/Sydney')::date AS d FROM payments ORDER BY received_at DESC LIMIT 1`,
    );
    const payload = { tenantId: ids.bondi, businessDate: day!.d };
    await d.p['reconciliation.run'](payload);
    await d.p['reconciliation.run'](payload);
    const rows = await inBondi<{
      status: string;
      collected_cents: number;
      by_method: Record<string, number>;
      discrepancies: unknown[];
    }>('SELECT * FROM reconciliation_reports WHERE business_date = $1', [day!.d]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.collected_cents).toBeGreaterThan(0);
    expect(Object.values(rows[0]!.by_method).reduce((a, b) => a + b, 0)).toBe(
      rows[0]!.collected_cents,
    );
    expect(rows[0]!.discrepancies).toEqual([]);
  });

  it('reports a ledger mismatch and marks itself incomplete when it cannot finish', async () => {
    await inBondi(`UPDATE invoices SET paid_cents = 1 WHERE number = 'T-OVERDUE'`);
    await d.p['reconciliation.run']({ tenantId: ids.bondi, businessDate: '2026-01-05' });
    const [r] = await inBondi<{ discrepancies: object[] }>(
      `SELECT discrepancies FROM reconciliation_reports WHERE business_date = '2026-01-05'`,
    );
    expect(r!.discrepancies).toEqual([{ invoice: 'T-OVERDUE', recordedCents: 1, ledgerCents: 0 }]);
    await inBondi(`UPDATE invoices SET paid_cents = 0 WHERE number = 'T-OVERDUE'`);

    await handleExhausted(d, 'reconciliation.run', {
      tenantId: ids.bondi,
      businessDate: '2026-01-06',
    });
    const [bad] = await inBondi<{ status: string }>(
      `SELECT status FROM reconciliation_reports WHERE business_date = '2026-01-06'`,
    );
    expect(bad!.status).toBe('incomplete');
  });
});

describe('attachments', () => {
  const PDF = Buffer.from('%PDF-1.7 hello');
  const insert = async (content: Buffer | null, category = 'xray', type = 'application/pdf') => {
    const key = randomBytes(6).toString('hex');
    if (content) files.quarantine.set(key, content);
    const [row] = await inBondi<{ id: string }>(
      `INSERT INTO attachments (tenant_id, patient_id, category, file_name, file_url, file_type, size_bytes, status, uploaded_by)
       VALUES ($1, $2, $3, 'f', $4, $5, 10, 'scanning', $6) RETURNING id`,
      [ids.bondi, ids.biscuit, category, key, type, ids.james],
    );
    return { id: row!.id, key };
  };
  const run = (id: string) => d.p['attachment.process']({ tenantId: ids.bondi, attachmentId: id });
  const statusOf = async (id: string) =>
    (await inBondi<{ status: string }>('SELECT status FROM attachments WHERE id = $1', [id]))[0]!
      .status;

  it('promotes a clean file once', async () => {
    const a = await insert(PDF);
    await run(a.id);
    await run(a.id);
    expect(await statusOf(a.id)).toBe('ready');
    expect(d.storage.promote).toHaveBeenCalledTimes(1);
  });

  it('discards malware and files whose bytes contradict their type', async () => {
    d.scanner.scan.mockResolvedValueOnce({ clean: false, signature: 'EICAR' });
    const a = await insert(PDF);
    await run(a.id);
    const b = await insert(Buffer.from('<html>'));
    await run(b.id);
    expect([await statusOf(a.id), await statusOf(b.id)]).toEqual(['infected', 'infected']);
    expect(files.quarantine.has(a.key) || files.quarantine.has(b.key)).toBe(false);
  });

  it('recovers when an earlier attempt promoted the file and then died', async () => {
    const a = await insert(null);
    files.clean.set(a.key, PDF);
    await run(a.id);
    const b = await insert(null);
    await run(b.id);
    expect([await statusOf(a.id), await statusOf(b.id)]).toEqual(['ready', 'failed']);
  });

  it('sets the pet photo from a photo upload', async () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(4),
    ]);
    const a = await insert(png, 'photo', 'image/png');
    await run(a.id);
    const [p] = await inBondi<{ photo_key: string }>(
      'SELECT photo_key FROM patients WHERE id = $1',
      [ids.biscuit],
    );
    expect(p!.photo_key).toBe(a.key);
  });

  it('re-queues stalled scans and expires uploads that were never sent', async () => {
    const add = async (status: string) => {
      const [row] = await inBondi<{ id: string }>(
        `INSERT INTO attachments (tenant_id, patient_id, category, file_name, file_url, file_type, size_bytes,
           status, uploaded_by, created_at, updated_at)
         VALUES ($1, $2, 'xray', 'f', 'k', 'application/pdf', 1, $3, $4, now() - interval '2 days', now() - interval '2 days')
         RETURNING id`,
        [ids.bondi, ids.biscuit, status, ids.james],
      );
      return row!.id;
    };
    const stalled = await add('scanning');
    const unsent = await add('pending');
    await d.p['attachments.scanStale']({});
    expect(d.queue.named('attachment.process').map((j) => j.payload)).toEqual([
      { tenantId: ids.bondi, attachmentId: stalled },
    ]);
    expect(await statusOf(unsent)).toBe('failed');
  });

  it('marks the file failed once retries run out', async () => {
    const a = await insert(PDF);
    await handleExhausted(d, 'attachment.process', { tenantId: ids.bondi, attachmentId: a.id });
    expect(await statusOf(a.id)).toBe('failed');
  });

  it.each([
    ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff]), true],
    ['image/webp', Buffer.from('RIFFxxxxWEBP'), true],
    ['application/dicom', Buffer.concat([Buffer.alloc(128), Buffer.from('DICM')]), true],
    ['image/jpeg', Buffer.from('%PDF-'), false],
    ['text/html', Buffer.from('<'), false],
  ])('%s signature', (type, content, ok) => expect(contentMatchesType(content, type)).toBe(ok));
});

describe('retention', () => {
  it('scrubs only removed patients past the clinic’s period, files included', async () => {
    await inBondi(`UPDATE patients SET deleted_at = '2019-01-01' WHERE id = $1`, [ids.waffles]);
    await inBondi(`UPDATE patients SET deleted_at = now() - interval '1 year' WHERE id = $1`, [
      ids.miso,
    ]);
    await inBondi(
      `INSERT INTO attachments (tenant_id, patient_id, category, file_name, file_url, file_type, size_bytes, status, uploaded_by)
       VALUES ($1, $2, 'xray', 'chest.pdf', 'old-key', 'application/pdf', 1, 'ready', $3)`,
      [ids.bondi, ids.waffles, ids.james],
    );
    files.clean.set('old-key', Buffer.from('x'));
    d.storage.remove.mockRejectedValueOnce(new Error('storage down'));
    await expect(d.p['retention.scan']({})).rejects.toThrow('1 clinics failed');
    expect(await inBondi('SELECT 1 FROM patients WHERE purged_at IS NOT NULL')).toEqual([]);

    await d.p['retention.scan']({});
    await d.p['retention.scan']({});
    expect(files.clean.has('old-key')).toBe(false);
    const rows = await inBondi<{ id: string; name: string; microchip: string | null }>(
      'SELECT id, name, microchip FROM patients WHERE purged_at IS NOT NULL',
    );
    expect(rows).toEqual([{ id: ids.waffles, name: 'Removed', microchip: null }]);
    const records = await inBondi<{ notes_enc: string; diagnosis_enc: string | null }>(
      'SELECT notes_enc, diagnosis_enc FROM medical_records WHERE patient_id = $1',
      [ids.waffles],
    );
    expect(records.length).toBeGreaterThan(0);
    const cipher = new FieldCipher(TEST_KEY);
    for (const r of records) {
      expect(cipher.decrypt(r.notes_enc)).toBe('Removed under the retention policy');
      expect(r.diagnosis_enc).toBeNull();
    }
    expect(await inBondi('SELECT 1 FROM invoices LIMIT 1')).toHaveLength(1);
    await inBondi('UPDATE patients SET deleted_at = NULL WHERE id = $1', [ids.miso]);
  });
});

describe('other processors', () => {
  it('generates invoices inside the right tenant', async () => {
    let scope: unknown;
    d.invoices.generateForAppointment.mockImplementation(async () => {
      scope = t.db.scope;
      return { id: 'i' };
    });
    await d.p['invoice.generate']({ tenantId: ids.bondi, appointmentId: ids.biscuit });
    expect(scope).toEqual({ mode: 'tenant', tenantId: ids.bondi });
    await handleExhausted(d, 'invoice.generate', {
      tenantId: ids.bondi,
      appointmentId: ids.biscuit,
    });
    expect(d.invoices.markForReview).toHaveBeenCalledWith(ids.biscuit);
  });

  it('syncs an owner to the CRM when one is configured', async () => {
    await d.p['crm.syncOwner']({ tenantId: ids.bondi, ownerId: ids.davidOwner });
    const [o] = await inBondi<{ crm_id: string }>('SELECT crm_id FROM owners WHERE id = $1', [
      ids.davidOwner,
    ]);
    expect(o!.crm_id).toBe('sf-1');
    await makeDeps({ crm: null }).p['crm.syncOwner']({
      tenantId: ids.bondi,
      ownerId: ids.davidOwner,
    });
    await d.p['crm.syncOwner']({ tenantId: ids.freo, ownerId: ids.davidOwner });
    expect(d.crm!.upsertContact).toHaveBeenCalledTimes(1);
  });

  it('tells the requester when a report fails', async () => {
    d.reports.build.mockRejectedValue(new Error('boom'));
    await expect(d.p['report.generate']({ exportId: ids.org })).rejects.toThrow('boom');
    expect(d.reports.fail).toHaveBeenCalledWith(ids.org, expect.stringContaining('try again'));
    await handleExhausted(d, 'report.generate', {});
  });

  it('keeps going when one clinic fails, then fails the job', async () => {
    const real = t.db.transaction.bind(t.db);
    const spy = vi.spyOn(t.db, 'transaction').mockImplementation((fn) => {
      if (t.db.scope?.tenantId === ids.bondi) return Promise.reject(new Error('bondi down'));
      return real(fn);
    });
    await expect(d.p['vaccinations.scan']({})).rejects.toThrow('1 clinics failed');
    spy.mockRestore();
  });
});

describe('runner', () => {
  const runnerDeps = (process: () => Promise<void>) => ({
    db: t.db,
    logger: d.logger,
    processors: { ...d.p, 'reminders.scan24h': process },
    onExhausted: vi.fn().mockResolvedValue(undefined),
    metrics: { duration: vi.fn() },
  });
  const job = { id: '1', name: 'reminders.scan24h' as const, data: {}, attemptsMade: 0 };

  it('measures success and failure', async () => {
    const ok = runnerDeps(async () => undefined);
    await runJob(ok, job);
    expect(ok.metrics.duration).toHaveBeenCalledWith(
      'reminders.scan24h',
      expect.any(Number),
      'completed',
    );
    const bad = runnerDeps(() => Promise.reject(new Error('x')));
    await expect(runJob(bad, job)).rejects.toThrow('x');
    expect(bad.metrics.duration).toHaveBeenCalledWith(
      'reminders.scan24h',
      expect.any(Number),
      'failed',
    );
  });

  it('rejects malformed payloads and slow jobs', async () => {
    await expect(
      runJob(
        runnerDeps(async () => undefined),
        { ...job, name: 'invoice.generate' },
      ),
    ).rejects.toThrow();
    await expect(withTimeout('slow', 5, new Promise(() => undefined))).rejects.toThrow(
      'exceeded 5ms',
    );
  });

  it('records a dead letter once, with PII removed', async () => {
    const deps = runnerDeps(async () => undefined);
    const dead = {
      ...job,
      queue: 'default',
      id: 'dead-1',
      data: { tenantId: ids.bondi },
      attemptsMade: 4,
    };
    await recordDeadLetter(deps, dead, new Error('could not mail a@b.com'));
    await recordDeadLetter(deps, dead, new Error('again'));
    const rows = await inBondi<{ error: string }>(
      `SELECT error FROM dead_letters WHERE job_id = 'dead-1'`,
    );
    expect(rows).toEqual([{ error: 'could not mail [email]' }]);
  });
});

describe('BullMQ', () => {
  const closers: (() => Promise<unknown>)[] = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });

  it('runs a job through Redis, deduplicates ids, dead-letters failures and shuts down', async () => {
    const prefix = `test-${randomBytes(4).toString('hex')}`;
    const queue = new BullJobQueue(connection(), prefix);
    closers.push(() => queue.close());
    await queue.installSchedules();
    await queue.installSchedules();

    const seen: string[] = [];
    const onExhausted = vi.fn().mockResolvedValue(undefined);
    const processors = {
      ...d.p,
      'invoice.generate': async (p: { appointmentId: string }) => void seen.push(p.appointmentId),
      'report.generate': () => Promise.reject(new Error('cannot build')),
    };
    await queue.enqueue(
      'invoice.generate',
      { tenantId: ids.bondi, appointmentId: ids.biscuit },
      { jobId: 'a:1' },
    );
    await queue.enqueue(
      'invoice.generate',
      { tenantId: ids.bondi, appointmentId: ids.biscuit },
      { jobId: 'a:1' },
    );
    await queue.enqueue('report.generate', { exportId: ids.org }, { jobId: 'r1' });
    const workers = startWorkers(
      { db: t.db, logger: d.logger, processors, onExhausted },
      connection(),
      prefix,
    );
    closers.unshift(() => workers.close(2_000));

    await vi.waitFor(() => {
      expect(seen).toEqual([ids.biscuit]);
      expect(onExhausted).toHaveBeenCalledTimes(1);
    }, 10_000);
    const stats = await queue.stats();
    expect(stats.find((s) => s.queue === 'default')).toMatchObject({ completed: 1 });
    expect(stats.find((s) => s.queue === 'default')!.delayed).toBe(SCHEDULES.length);
    expect(stats.find((s) => s.queue === 'reports')).toMatchObject({ failed: 1 });
  }, 20_000);
});

describe('documents', () => {
  it('renders invoices, records and reports as PDFs', async () => {
    const lines = Array.from({ length: 60 }, (_, i) => ({
      description: `Item ${i}`,
      quantity: 1,
      unitPriceCents: 100,
      totalCents: 100,
    }));
    const invoice = await invoicePdf({
      clinic: { name: 'Bondi', address: 'x', phone: null, colour: '#0f6b5c' },
      number: 'INV-1',
      ownerName: 'David',
      patientName: 'Biscuit',
      issuedOn: '2026-11-30',
      dueDate: '2026-12-14',
      currency: 'AUD',
      lines,
      subtotalCents: 6000,
      taxCents: 600,
      totalCents: 6600,
      paidCents: 0,
    });
    const record = await patientRecordPdf({
      clinicName: 'Bondi',
      patient: {
        name: 'Biscuit',
        species: 'dog',
        breed: 'Collie',
        dob: '2020-01-01',
        microchip: '123456789',
        allergies: [],
      },
      visits: [{ date: '2026-01-01', vet: 'Dr James', summary: 'Fine', treatments: ['C5'] }],
      vaccinations: [{ vaccine: 'C5', givenOn: '2026-01-01', dueOn: null }],
    });
    const empty = await patientRecordPdf({
      clinicName: 'B',
      patient: {
        name: 'X',
        species: 'cat',
        breed: null,
        dob: null,
        microchip: null,
        allergies: ['a'],
      },
      visits: [],
      vaccinations: [],
    });
    const report = await reportPdf({
      title: 'R',
      subtitle: 's',
      headers: ['A', 'B'],
      rows: [['1', '2']],
    });
    const none = await reportPdf({ title: 'R', subtitle: 's', headers: ['A'], rows: [] });
    for (const pdf of [invoice, record, empty, report, none])
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(invoice.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  });
});
