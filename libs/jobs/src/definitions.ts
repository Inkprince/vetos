import { z } from 'zod';

const tenantJob = z.object({ tenantId: z.uuid() });

export interface JobDefinition<T extends z.ZodType = z.ZodType> {
  queue: 'default' | 'reports';
  /** Payloads carry ids only; processors load the records themselves. */
  payload: T;
  attempts: number;
  /** Delay before each retry. The last value repeats. */
  backoffMs: readonly number[];
  timeoutMs: number;
}

const MINUTE = 60_000;
const define = <T extends z.ZodType>(d: JobDefinition<T>): JobDefinition<T> => d;
const scan = (timeoutMs = 2 * MINUTE) =>
  define({
    queue: 'default',
    payload: z.object({}),
    attempts: 4,
    backoffMs: [MINUTE, 5 * MINUTE, 15 * MINUTE],
    timeoutMs,
  });

export const JOBS = {
  'reminders.scan24h': scan(),
  'reminders.scan1h': scan(),
  'vaccinations.scan': scan(5 * MINUTE),
  'invoices.scanOverdue': scan(5 * MINUTE),
  'reconciliation.scan': scan(),
  'attachments.scanStale': scan(),
  'retention.scan': scan(10 * MINUTE),
  'notification.deliver': define({
    queue: 'default',
    payload: tenantJob.extend({ notificationId: z.uuid() }),
    attempts: 4,
    backoffMs: [MINUTE, 5 * MINUTE, 15 * MINUTE],
    timeoutMs: 30_000,
  }),
  'invoice.generate': define({
    queue: 'default',
    payload: tenantJob.extend({ appointmentId: z.uuid() }),
    attempts: 6,
    backoffMs: [MINUTE, 2 * MINUTE, 4 * MINUTE, 8 * MINUTE, 16 * MINUTE],
    timeoutMs: MINUTE,
  }),
  'reconciliation.run': define({
    queue: 'default',
    payload: tenantJob.extend({ businessDate: z.iso.date() }),
    attempts: 3,
    backoffMs: [30 * MINUTE],
    timeoutMs: 5 * MINUTE,
  }),
  'attachment.process': define({
    queue: 'default',
    payload: tenantJob.extend({ attachmentId: z.uuid() }),
    attempts: 4,
    backoffMs: [30_000, MINUTE, 5 * MINUTE],
    timeoutMs: 2 * MINUTE,
  }),
  'crm.syncOwner': define({
    queue: 'default',
    payload: tenantJob.extend({ ownerId: z.uuid() }),
    attempts: 4,
    backoffMs: [MINUTE, 5 * MINUTE, 15 * MINUTE],
    timeoutMs: 30_000,
  }),
  'report.generate': define({
    queue: 'reports',
    payload: z.object({ exportId: z.uuid() }),
    attempts: 1,
    backoffMs: [],
    timeoutMs: 10 * MINUTE,
  }),
} as const;

export type JobName = keyof typeof JOBS;
export type JobPayload<N extends JobName> = z.infer<(typeof JOBS)[N]['payload']>;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

export const SCHEDULES: { name: JobName; pattern: string }[] = [
  { name: 'reminders.scan24h', pattern: '*/15 * * * *' },
  { name: 'reminders.scan1h', pattern: '*/5 * * * *' },
  { name: 'reconciliation.scan', pattern: '*/15 * * * *' },
  { name: 'attachments.scanStale', pattern: '*/30 * * * *' },
  { name: 'invoices.scanOverdue', pattern: '0 * * * *' },
  // Sunday 16:00 UTC: the small hours of Monday.
  { name: 'retention.scan', pattern: '0 16 * * 0' },
  // Sunday 22:00 UTC is Monday morning across Australia.
  { name: 'vaccinations.scan', pattern: '0 22 * * 0' },
];

/** Full jitter up to 20% keeps recovering jobs from hitting a provider in one wave. */
export function backoffDelay(
  definition: Pick<JobDefinition, 'backoffMs'>,
  attemptsMade: number,
  random: () => number = Math.random,
): number {
  const { backoffMs } = definition;
  const base = backoffMs[Math.min(attemptsMade - 1, backoffMs.length - 1)] ?? 0;
  return Math.round(base * (1 + random() * 0.2));
}
