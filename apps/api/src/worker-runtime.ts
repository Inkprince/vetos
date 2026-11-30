import type { INestApplicationContext } from '@nestjs/common';
import {
  type BullJobQueue,
  type RunningWorkers,
  createProcessors,
  handleExhausted,
  startWorkers,
} from '@vetos/jobs';
import { jobMetrics, observeGauges } from './common/metrics';
import {
  CIPHER,
  CLOCK,
  CONFIG,
  CRM,
  DATABASE,
  EMAIL,
  JOB_QUEUE,
  LOGGER,
  SCANNER,
  SMS,
  STORAGE,
} from './common/tokens';
import type { Config } from './config';
import { BillingService } from './modules/billing/billing.service';
import { ReportingService } from './modules/reporting/reporting.module';

/** Wires the job processors to the same services the API uses. */
export async function startJobRuntime(app: INestApplicationContext): Promise<RunningWorkers> {
  const get = <T>(token: symbol | (abstract new (...args: never[]) => T)) =>
    app.get<T>(token as never, { strict: false });
  const config = get<Config>(CONFIG);
  const queue = get<BullJobQueue>(JOB_QUEUE);
  const deps = {
    db: get<import('@vetos/db').Database>(DATABASE),
    queue,
    email: get<import('@vetos/jobs').EmailPort>(EMAIL),
    sms: get<import('@vetos/jobs').SmsPort>(SMS),
    storage: get<import('@vetos/jobs').StoragePort>(STORAGE),
    scanner: get<import('@vetos/jobs').ScannerPort>(SCANNER),
    crm: get<import('@vetos/jobs').CrmPort | null>(CRM),
    cipher: get<import('@vetos/utils/server').FieldCipher>(CIPHER),
    logger: get<import('@vetos/utils/server').JsonLogger>(LOGGER),
    clock: get<() => Date>(CLOCK),
    invoices: get(BillingService),
    reports: get(ReportingService),
    portalUrl: config.PORTAL_URL,
    webUrl: config.WEB_URL,
  };
  await queue.installSchedules();
  observeGauges({ queueDepth: () => queue.stats(), pool: () => deps.db.poolStats });
  return startWorkers(
    {
      db: deps.db,
      logger: deps.logger,
      processors: createProcessors(deps),
      onExhausted: (name, payload) => handleExhausted(deps, name, payload),
      metrics: jobMetrics,
    },
    { url: config.REDIS_URL, maxRetriesPerRequest: null },
  );
}
