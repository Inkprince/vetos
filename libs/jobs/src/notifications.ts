import type { Database } from '@vetos/db';
import type { NotificationChannel, NotificationType } from '@vetos/utils';
import type { JobQueuePort } from './ports';

export const DEFAULT_CHANNELS: Record<NotificationType, readonly NotificationChannel[]> = {
  appointment_reminder_24h: ['email', 'sms'],
  appointment_reminder_1h: ['sms'],
  appointment_booked: ['email', 'in_app'],
  appointment_cancelled: ['email', 'in_app'],
  appointment_rescheduled: ['email', 'in_app'],
  vaccination_due: ['email', 'in_app'],
  invoice_issued: ['email', 'in_app'],
  invoice_overdue: ['email', 'in_app'],
  payment_received: ['email', 'in_app'],
  message_received: ['email', 'in_app'],
  task_overdue: ['in_app'],
  job_failed: ['in_app', 'email'],
  reconciliation_ready: ['in_app'],
};

export interface NotificationRequest {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Path inside the app, for in-app links. */
  link?: string;
  /** Identifies the event. One notification per event, user and channel, ever. */
  dedupeKey: string;
  data?: Record<string, string>;
}

/**
 * Creates notification rows and queues the external ones. Runs inside the caller's tenant
 * transaction; the unique dedupe key makes a retried caller harmless.
 */
export async function createNotifications(
  db: Database,
  queue: JobQueuePort,
  requests: readonly NotificationRequest[],
): Promise<number> {
  if (requests.length === 0) return 0;
  const { tenantId } = db;
  const prefs = await db.query<{ user_id: string; type: string; channels: NotificationChannel[] }>(
    'SELECT user_id, type, channels FROM notification_preferences WHERE user_id = ANY($1::uuid[])',
    [[...new Set(requests.map((r) => r.userId))]],
  );
  const chosen = new Map(prefs.map((p) => [`${p.user_id}:${p.type}`, p.channels]));

  let created = 0;
  for (const r of requests) {
    const channels = chosen.get(`${r.userId}:${r.type}`) ?? DEFAULT_CHANNELS[r.type];
    for (const channel of channels) {
      const inApp = channel === 'in_app';
      const row = await db.one<{ id: string }>(
        `INSERT INTO notifications (tenant_id, user_id, type, channel, payload, status, dedupe_key, sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id`,
        [
          tenantId,
          r.userId,
          r.type,
          channel,
          JSON.stringify({ title: r.title, body: r.body, link: r.link ?? null, ...(r.data ?? {}) }),
          inApp ? 'sent' : 'pending',
          `${r.dedupeKey}:${r.userId}:${channel}`,
          inApp ? new Date() : null,
        ],
      );
      if (!row) continue;
      created += 1;
      if (!inApp) {
        await db.afterCommit(() =>
          queue.enqueue(
            'notification.deliver',
            { tenantId, notificationId: row.id },
            { jobId: `notification-${row.id}` },
          ),
        );
      }
    }
  }
  return created;
}

export const ADMIN_ROLES = ['clinic_admin'] as const;

export async function notifyAdmins(
  db: Database,
  queue: JobQueuePort,
  request: Omit<NotificationRequest, 'userId'>,
): Promise<number> {
  const admins = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE tenant_id = $1 AND role = ANY($2) AND active AND deleted_at IS NULL`,
    [db.tenantId, [...ADMIN_ROLES]],
  );
  return createNotifications(
    db,
    queue,
    admins.map((a) => ({ ...request, userId: a.id })),
  );
}
