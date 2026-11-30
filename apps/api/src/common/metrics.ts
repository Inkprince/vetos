import { metrics } from '@opentelemetry/api';

/** Instruments are no-ops until Application Insights is configured in telemetry.ts. */
const meter = metrics.getMeter('vetos');
const operationDuration = meter.createHistogram('vetos.graphql.duration', { unit: 'ms' });
const operationErrors = meter.createCounter('vetos.graphql.errors');
const jobDuration = meter.createHistogram('vetos.job.duration', { unit: 'ms' });
const remindersSent = meter.createCounter('vetos.reminders.sent');

export interface GaugeSources {
  queueDepth: () => Promise<{ queue: string; waiting: number }[]>;
  pool: () => { total: number; idle: number; waiting: number; max: number };
}

export function observeGauges(sources: GaugeSources): void {
  meter.createObservableGauge('vetos.queue.depth').addCallback(async (result) => {
    for (const q of await sources.queueDepth().catch(() => []))
      result.observe(q.waiting, { queue: q.queue });
  });
  meter.createObservableGauge('vetos.db.pool.utilisation', { unit: '%' }).addCallback((result) => {
    const p = sources.pool();
    result.observe(((p.total - p.idle) / p.max) * 100);
  });
}

export const recordOperation = (operation: string, ms: number, errors: number): void => {
  operationDuration.record(ms, { operation });
  if (errors > 0) operationErrors.add(errors, { operation });
};

export const jobMetrics = {
  duration(name: string, ms: number, outcome: 'completed' | 'failed'): void {
    jobDuration.record(ms, { job: name, outcome });
    if (name === 'notification.deliver' && outcome === 'completed') remindersSent.add(1);
  },
};
