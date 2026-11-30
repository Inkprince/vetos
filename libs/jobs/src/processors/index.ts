import type { Database } from '@vetos/db';
import {
  formatDateTime,
  formatMoney,
  localDate,
  localTime,
  resolveSettings,
  weekday,
} from '@vetos/utils';
import type { ClinicSettings, GroupSettings } from '@vetos/utils';
import type { FieldCipher, JsonLogger } from '@vetos/utils/server';
import type { JobName, JobPayload } from '../definitions';
import { createNotifications, notifyAdmins } from '../notifications';
import type {
  Clock,
  CrmPort,
  EmailPort,
  InvoiceGeneratorPort,
  JobQueuePort,
  ReportBuilderPort,
  ScannerPort,
  SmsPort,
  StoragePort,
} from '../ports';

export interface ProcessorDeps {
  db: Database;
  queue: JobQueuePort;
  email: EmailPort;
  sms: SmsPort;
  storage: StoragePort;
  scanner: ScannerPort;
  crm: CrmPort | null;
  invoices: InvoiceGeneratorPort;
  reports: ReportBuilderPort;
  cipher: FieldCipher;
  logger: JsonLogger;
  clock: Clock;
  portalUrl: string;
  webUrl: string;
}

export type Processors = { [N in JobName]: (payload: JobPayload<N>) => Promise<void> };

const escapeHtml = (v: string) =>
  v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

interface ActiveTenant {
  id: string;
  timezone: string;
  settings: ClinicSettings;
}

export function createProcessors(deps: ProcessorDeps): Processors {
  const { db, queue, clock, cipher } = deps;

  async function activeTenants(): Promise<ActiveTenant[]> {
    const rows = await db.asPrivileged(() =>
      db.query<{
        id: string;
        timezone: string;
        tenant_config: Partial<ClinicSettings>;
        settings: GroupSettings;
      }>(
        `SELECT t.id, t.timezone, t.tenant_config, o.settings
         FROM tenants t JOIN organisations o ON o.id = t.org_id WHERE t.status = 'active'`,
      ),
    );
    return rows.map((r) => ({
      id: r.id,
      timezone: r.timezone,
      settings: resolveSettings(r.settings, r.tenant_config),
    }));
  }

  /** One clinic's failure must not stop the others; the job still fails so it is retried. */
  async function forEachTenant(work: (t: ActiveTenant) => Promise<void>): Promise<void> {
    const failures: unknown[] = [];
    for (const tenant of await activeTenants()) {
      try {
        await db.asTenant(tenant.id, () => work(tenant));
      } catch (error) {
        failures.push(error);
        deps.logger.error('job.tenant_failed', { tenantId: tenant.id, error });
      }
    }
    if (failures.length > 0)
      throw new AggregateError(failures, `${failures.length} clinics failed`);
  }

  async function remind(kind: '24h' | '1h'): Promise<void> {
    const now = clock();
    const hours = kind === '24h' ? 24 : 1;
    await forEachTenant(async (tenant) => {
      if (!(kind === '24h' ? tenant.settings.reminders24h : tenant.settings.reminders1h)) return;
      await db.transaction(async () => {
        const due = await db.query<{
          id: string;
          start_time: Date;
          user_id: string;
          patient: string;
          clinic: string;
        }>(
          `SELECT a.id, a.start_time, o.user_id, p.name AS patient, t.name AS clinic
           FROM appointments a
           JOIN patients p ON p.id = a.patient_id AND p.tenant_id = a.tenant_id
           JOIN owners o ON o.id = p.owner_id AND o.tenant_id = a.tenant_id
           JOIN tenants t ON t.id = a.tenant_id
           WHERE a.status IN ('scheduled', 'confirmed') AND a.deleted_at IS NULL
             AND a.start_time > $1::timestamptz
             AND a.start_time <= $1::timestamptz + make_interval(hours => $2)
             -- Someone who has just booked does not need reminding yet.
             AND a.created_at < a.start_time - make_interval(hours => $2)`,
          [now, hours],
        );
        await createNotifications(
          db,
          queue,
          due.map((a) => ({
            userId: a.user_id,
            type:
              kind === '24h'
                ? ('appointment_reminder_24h' as const)
                : ('appointment_reminder_1h' as const),
            title: `Reminder: ${a.patient} at ${a.clinic}`,
            body: `${a.patient} has an appointment at ${a.clinic} on ${formatDateTime(a.start_time, tenant.timezone)}.`,
            link: '/appointments',
            // The start time is part of the key, so a rescheduled visit is reminded again.
            dedupeKey: `reminder${kind}:${a.id}:${a.start_time.toISOString()}`,
          })),
        );
      });
    });
  }

  return {
    'reminders.scan24h': () => remind('24h'),
    'reminders.scan1h': async () => {
      await remind('1h');
      // Outbox sweep: covers a process that died between committing a row and queueing its job.
      await forEachTenant(async (tenant) => {
        const stuck = await db.query<{ id: string }>(
          `SELECT id FROM notifications WHERE status = 'pending' AND created_at < now() - interval '5 minutes'`,
        );
        for (const { id } of stuck) {
          await queue.enqueue(
            'notification.deliver',
            { tenantId: tenant.id, notificationId: id },
            { jobId: `notification-${id}` },
          );
        }
      });
    },

    'vaccinations.scan': () =>
      forEachTenant(async (tenant) => {
        const today = localDate(clock(), tenant.timezone);
        await db.transaction(async () => {
          const due = await db.query<{
            id: string;
            vaccine: string;
            due_on: string;
            user_id: string;
            patient: string;
          }>(
            `SELECT v.id, v.vaccine, v.due_on, o.user_id, p.name AS patient
             FROM vaccinations v
             JOIN patients p ON p.id = v.patient_id AND p.tenant_id = v.tenant_id AND p.deleted_at IS NULL
             JOIN owners o ON o.id = p.owner_id AND o.tenant_id = v.tenant_id
             WHERE v.deleted_at IS NULL AND v.due_on BETWEEN $1::date - 30 AND $1::date + 30
               AND NOT EXISTS (SELECT 1 FROM vaccinations n WHERE n.patient_id = v.patient_id
                 AND n.vaccine = v.vaccine AND n.administered_on > v.administered_on AND n.deleted_at IS NULL)`,
            [today],
          );
          await createNotifications(
            db,
            queue,
            due.map((v) => ({
              userId: v.user_id,
              type: 'vaccination_due' as const,
              title: `${v.patient} is due for a ${v.vaccine} vaccination`,
              body: `${v.patient}'s ${v.vaccine} booster ${v.due_on < today ? 'was' : 'is'} due on ${v.due_on}. Book a visit online.`,
              link: '/book',
              dedupeKey: `vaccination:${v.id}:${v.due_on}`,
            })),
          );
        });
      }),

    'invoices.scanOverdue': () =>
      forEachTenant(async (tenant) => {
        const today = localDate(clock(), tenant.timezone);
        await db.transaction(async () => {
          const overdue = await db.query<{
            id: string;
            number: string;
            balance: number;
            user_id: string;
            currency: string;
          }>(
            `UPDATE invoices i SET status = 'overdue'
             FROM owners o
             WHERE o.id = i.owner_id AND o.tenant_id = i.tenant_id AND i.deleted_at IS NULL
               AND i.status IN ('issued', 'partially_paid') AND i.due_date < $1::date
             RETURNING i.id, i.number, i.total_cents - i.paid_cents AS balance, o.user_id, i.currency`,
            [today],
          );
          await createNotifications(
            db,
            queue,
            overdue.map((i) => ({
              userId: i.user_id,
              type: 'invoice_overdue' as const,
              title: `Invoice ${i.number} is overdue`,
              body: `${formatMoney(i.balance, i.currency)} is outstanding on invoice ${i.number}. You can pay online.`,
              link: `/invoices/${i.id}`,
              dedupeKey: `invoice-overdue:${i.id}`,
            })),
          );
        });
      }),

    'reconciliation.scan': () =>
      forEachTenant(async (tenant) => {
        const now = clock();
        const today = localDate(now, tenant.timezone);
        const hours = tenant.settings.openingHours[weekday(today)];
        if (!hours || localTime(now, tenant.timezone) < hours.close) return;
        const existing = await db.one(
          'SELECT 1 FROM reconciliation_reports WHERE business_date = $1',
          [today],
        );
        if (existing) return;
        await queue.enqueue(
          'reconciliation.run',
          { tenantId: tenant.id, businessDate: today },
          { jobId: `reconciliation-${tenant.id}-${today}` },
        );
      }),

    'reconciliation.run': ({ tenantId, businessDate }) =>
      db.asTenant(tenantId, () =>
        db.transaction(async () => {
          const tenant = await db.one<{ timezone: string }>(
            'SELECT timezone FROM tenants WHERE id = $1',
            [tenantId],
          );
          if (!tenant) throw new Error('Tenant not found');
          const day = `(ts AT TIME ZONE $2)::date = $1::date`;
          const [invoiced, collected, outstanding, unbilled, unsigned, mismatches] = [
            await db.one<{ n: number }>(
              `SELECT COALESCE(sum(total_cents), 0)::bigint AS n FROM invoices WHERE issued_on = $1 AND status <> 'void'`,
              [businessDate],
            ),
            await db.query<{ method: string; n: number }>(
              `SELECT method, sum(amount_cents)::bigint AS n
               FROM (SELECT method, amount_cents, received_at AS ts FROM payments) p WHERE ${day} GROUP BY method`,
              [businessDate, tenant.timezone],
            ),
            await db.one<{ n: number }>(
              `SELECT COALESCE(sum(total_cents - paid_cents), 0)::bigint AS n FROM invoices
               WHERE status IN ('issued', 'partially_paid', 'overdue')`,
            ),
            await db.query<{ id: string }>(
              `SELECT a.id FROM (SELECT *, completed_at AS ts FROM appointments WHERE status = 'completed') a
               WHERE ${day} AND NOT EXISTS
                 (SELECT 1 FROM invoices i WHERE i.appointment_id = a.id AND i.status <> 'void')`,
              [businessDate, tenant.timezone],
            ),
            await db.query<{ id: string; vet_id: string }>(
              `SELECT a.id, a.vet_id FROM (SELECT *, completed_at AS ts FROM appointments WHERE status = 'completed') a
               WHERE ${day} AND NOT EXISTS
                 (SELECT 1 FROM medical_records r WHERE r.appointment_id = a.id AND r.deleted_at IS NULL)`,
              [businessDate, tenant.timezone],
            ),
            await db.query<{ number: string; paid: number; ledger: number }>(
              `SELECT i.number, i.paid_cents AS paid, COALESCE(sum(p.amount_cents), 0)::bigint AS ledger
               FROM invoices i LEFT JOIN payments p ON p.invoice_id = i.id AND p.tenant_id = i.tenant_id
               GROUP BY i.id HAVING COALESCE(sum(p.amount_cents), 0) <> i.paid_cents`,
            ),
          ];
          const byMethod = Object.fromEntries(collected.map((c) => [c.method, c.n]));
          const total = collected.reduce((sum, c) => sum + c.n, 0);
          const discrepancies = mismatches.map((m) => ({
            invoice: m.number,
            recordedCents: m.paid,
            ledgerCents: m.ledger,
          }));
          await db.query(
            `INSERT INTO reconciliation_reports (tenant_id, business_date, status, invoiced_cents, collected_cents,
               outstanding_cents, by_method, unbilled_appointments, discrepancies)
             VALUES ($1, $2, 'complete', $3, $4, $5, $6, $7, $8)
             ON CONFLICT (tenant_id, business_date) DO UPDATE SET status = 'complete',
               invoiced_cents = EXCLUDED.invoiced_cents, collected_cents = EXCLUDED.collected_cents,
               outstanding_cents = EXCLUDED.outstanding_cents, by_method = EXCLUDED.by_method,
               unbilled_appointments = EXCLUDED.unbilled_appointments, discrepancies = EXCLUDED.discrepancies`,
            [
              tenantId,
              businessDate,
              invoiced?.n ?? 0,
              total,
              outstanding?.n ?? 0,
              JSON.stringify(byMethod),
              unbilled.length,
              JSON.stringify(discrepancies),
            ],
          );
          await notifyAdmins(db, queue, {
            type: 'reconciliation_ready',
            title: `End-of-day report for ${businessDate}`,
            body: `${formatMoney(total)} collected. ${unbilled.length} visits not billed. ${discrepancies.length} discrepancies.`,
            link: '/billing/reconciliation',
            dedupeKey: `reconciliation:${businessDate}`,
          });
          await createNotifications(
            db,
            queue,
            unsigned.map((a) => ({
              userId: a.vet_id,
              type: 'task_overdue' as const,
              title: 'A visit still needs its notes',
              body: 'You completed a visit today that has no medical record yet.',
              link: `/calendar/appointment/${a.id}`,
              dedupeKey: `unsigned:${a.id}`,
            })),
          );
        }),
      ),

    'notification.deliver': ({ tenantId, notificationId }) =>
      db.asTenant(tenantId, async () => {
        const n = await db.one<{
          status: string;
          channel: string;
          payload: { title: string; body: string; link: string | null };
          role: string;
          email_enc: string;
          phone_enc: string | null;
        }>(
          `SELECT n.status, n.channel, n.payload, u.role, u.email_enc, o.phone_enc
           FROM notifications n JOIN users u ON u.id = n.user_id
           LEFT JOIN owners o ON o.user_id = u.id AND o.tenant_id = n.tenant_id
           WHERE n.id = $1`,
          [notificationId],
        );
        if (!n || n.status === 'sent' || n.status === 'skipped') return;
        const setStatus = (status: string) =>
          db.query(
            `UPDATE notifications SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1`,
            [notificationId, status],
          );
        if (n.channel === 'sms') {
          const phone = cipher.decryptNullable(n.phone_enc);
          if (!phone) {
            await setStatus('skipped');
            return;
          }
          await deps.sms.send(phone, n.payload.body, notificationId);
        } else {
          const app = n.role === 'pet_owner' ? deps.portalUrl : deps.webUrl;
          const link = n.payload.link ? `${app}${n.payload.link}` : null;
          await deps.email.send(
            {
              to: cipher.decrypt(n.email_enc),
              subject: n.payload.title,
              text: link ? `${n.payload.body}\n\n${link}` : n.payload.body,
              html: `<p>${escapeHtml(n.payload.body)}</p>${link ? `<p><a href="${escapeHtml(link)}">Open VetOS</a></p>` : ''}`,
            },
            notificationId,
          );
        }
        await setStatus('sent');
        deps.logger.info('notification.sent', { notificationId, channel: n.channel });
      }),

    'invoice.generate': ({ tenantId, appointmentId }) =>
      db.asTenant(tenantId, async () => {
        await deps.invoices.generateForAppointment(appointmentId);
      }),

    'attachments.scanStale': () =>
      forEachTenant(async (tenant) => {
        const stuck = await db.query<{ id: string }>(
          `SELECT id FROM attachments WHERE status = 'scanning' AND updated_at < now() - interval '30 minutes'`,
        );
        for (const { id } of stuck) {
          await queue.enqueue('attachment.process', { tenantId: tenant.id, attachmentId: id });
        }
        // Uploads that were requested and never sent.
        await db.query(
          `UPDATE attachments SET status = 'failed' WHERE status = 'pending' AND created_at < now() - interval '1 day'`,
        );
      }),

    /**
     * Applies each clinic's retention period to patients that were removed. Clinical text and files are
     * destroyed; the skeleton rows stay, because invoices and the audit trail refer to them.
     */
    'retention.scan': () =>
      forEachTenant(async (tenant) => {
        const expired = await db.query<{ id: string }>(
          `SELECT id FROM patients WHERE purged_at IS NULL
             AND deleted_at < $1::timestamptz - make_interval(years => $2) LIMIT 200`,
          [clock(), tenant.settings.retentionYears],
        );
        const scrubbed = cipher.encrypt('Removed under the retention policy');
        for (const { id } of expired) {
          const files = await db.query<{ file_url: string }>(
            'SELECT file_url FROM attachments WHERE patient_id = $1',
            [id],
          );
          // Files go first: if a delete fails the patient is not marked, and the next run repeats it.
          for (const f of files) await deps.storage.remove(f.file_url);
          await db.transaction(async () => {
            await db.query(
              `UPDATE medical_records SET notes_enc = $2, diagnosis_enc = NULL, summary_enc = NULL,
                 deleted_at = COALESCE(deleted_at, now()) WHERE patient_id = $1`,
              [id, scrubbed],
            );
            await db.query(
              `UPDATE attachments SET file_name = 'Removed', deleted_at = COALESCE(deleted_at, now())
               WHERE patient_id = $1`,
              [id],
            );
            await db.query(
              `UPDATE lab_results SET result_value = 'Removed', deleted_at = COALESCE(deleted_at, now())
               WHERE patient_id = $1`,
              [id],
            );
            await db.query(
              `UPDATE patients SET name = 'Removed', microchip = NULL, allergies = '{}', photo_key = NULL,
                 purged_at = now() WHERE id = $1`,
              [id],
            );
          });
          deps.logger.info('retention.purged', { patientId: id, files: files.length });
        }
      }),

    'attachment.process': ({ tenantId, attachmentId }) =>
      db.asTenant(tenantId, async () => {
        const file = await db.one<{
          file_url: string;
          status: string;
          file_type: string;
          category: string;
          patient_id: string;
        }>(
          'SELECT file_url, status, file_type, category, patient_id FROM attachments WHERE id = $1',
          [attachmentId],
        );
        if (!file || file.status !== 'scanning') return;
        const finish = (status: string) =>
          db.query('UPDATE attachments SET status = $2 WHERE id = $1', [attachmentId, status]);

        // A previous attempt may have promoted the file and died before recording it.
        if (!(await deps.storage.exists('quarantine', file.file_url))) {
          await finish((await deps.storage.exists('clean', file.file_url)) ? 'ready' : 'failed');
          return;
        }
        const content = await deps.storage.read('quarantine', file.file_url);
        const verdict = await deps.scanner.scan(content);
        if (!verdict.clean || !contentMatchesType(content, file.file_type)) {
          await deps.storage.discard(file.file_url);
          await finish('infected');
          deps.logger.warn('attachment.rejected', {
            attachmentId,
            signature: verdict.signature ?? 'type mismatch',
          });
          return;
        }
        await deps.storage.promote(file.file_url);
        await db.transaction(async () => {
          await finish('ready');
          if (file.category === 'photo') {
            await db.query('UPDATE patients SET photo_key = $2 WHERE id = $1', [
              file.patient_id,
              file.file_url,
            ]);
          }
        });
      }),

    'crm.syncOwner': async ({ tenantId, ownerId }) => {
      const { crm } = deps;
      if (!crm) return;
      await db.asTenant(tenantId, async () => {
        const owner = await db.one<{ id: string; full_name: string; clinic: string }>(
          `SELECT o.id, u.full_name, t.name AS clinic FROM owners o
           JOIN users u ON u.id = o.user_id JOIN tenants t ON t.id = o.tenant_id WHERE o.id = $1`,
          [ownerId],
        );
        if (!owner) return;
        const crmId = await crm.upsertContact({
          externalId: owner.id,
          name: owner.full_name,
          clinic: owner.clinic,
        });
        await db.query('UPDATE owners SET crm_id = $2 WHERE id = $1', [ownerId, crmId]);
      });
    },

    'report.generate': async ({ exportId }) => {
      try {
        await deps.reports.build(exportId);
      } catch (error) {
        await deps.reports.fail(exportId, 'The report could not be generated. Please try again.');
        throw error;
      }
    },
  };
}

const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/jpeg': (b) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) =>
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) =>
    b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/dicom': (b) => b.subarray(128, 132).toString('latin1') === 'DICM',
};

/** The browser's declared type is a claim; the leading bytes are evidence. */
export const contentMatchesType = (content: Buffer, type: string): boolean =>
  SIGNATURES[type]?.(content) ?? false;

/** What happens once every retry is spent. */
export async function handleExhausted(
  deps: Pick<ProcessorDeps, 'db' | 'queue' | 'invoices' | 'logger'>,
  name: JobName,
  payload: Record<string, string | undefined>,
): Promise<void> {
  const { db, queue } = deps;
  const { tenantId } = payload;
  if (!tenantId) return;
  await db.asTenant(tenantId, async () => {
    const alert = (title: string, body: string, key: string) =>
      notifyAdmins(db, queue, {
        type: 'job_failed',
        title,
        body,
        link: '/settings/jobs',
        dedupeKey: key,
      });

    if (name === 'notification.deliver' && payload['notificationId']) {
      await db.query(`UPDATE notifications SET status = 'failed' WHERE id = $1`, [
        payload['notificationId'],
      ]);
      const n = await db.one<{ type: string }>('SELECT type FROM notifications WHERE id = $1', [
        payload['notificationId'],
      ]);
      // Alerting about a failed alert would loop.
      if (n?.type !== 'job_failed') {
        await alert(
          'A notification could not be delivered',
          'All retries failed. Check the jobs page for details.',
          `dead:${payload['notificationId']}`,
        );
      }
    } else if (name === 'invoice.generate' && payload['appointmentId']) {
      await deps.invoices.markForReview(payload['appointmentId']);
      await alert(
        'An invoice needs manual review',
        'It could not be generated automatically.',
        `dead:invoice:${payload['appointmentId']}`,
      );
    } else if (name === 'reconciliation.run' && payload['businessDate']) {
      await db.query(
        `INSERT INTO reconciliation_reports (tenant_id, business_date, status) VALUES ($1, $2, 'incomplete')
         ON CONFLICT (tenant_id, business_date) DO UPDATE SET status = 'incomplete'`,
        [tenantId, payload['businessDate']],
      );
      await alert(
        'End-of-day reconciliation is incomplete',
        `The report for ${payload['businessDate']} could not be completed.`,
        `dead:recon:${payload['businessDate']}`,
      );
    } else if (name === 'attachment.process' && payload['attachmentId']) {
      await db.query(
        `UPDATE attachments SET status = 'failed' WHERE id = $1 AND status = 'scanning'`,
        [payload['attachmentId']],
      );
    }
  });
}
