import { type ConnectionOptions, type Job, Worker } from 'bullmq';
import type { Database } from '@vetos/db';
import { type JsonLogger, logContext, redact } from '@vetos/utils/server';
import { JOBS, type JobName, backoffDelay } from './definitions';
import type { Processors } from './processors';
import { QUEUE_NAMES } from './queue';

export class JobTimeoutError extends Error {
  constructor(name: string, ms: number) {
    super(`Job ${name} exceeded ${ms}ms`);
    this.name = 'JobTimeoutError';
  }
}

export async function withTimeout<T>(name: string, ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new JobTimeoutError(name, ms)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export interface JobMetrics {
  duration(name: string, ms: number, outcome: 'completed' | 'failed'): void;
}

export interface WorkerDeps {
  db: Database;
  logger: JsonLogger;
  processors: Processors;
  onExhausted: (name: JobName, payload: Record<string, string | undefined>) => Promise<void>;
  metrics?: JobMetrics;
}

export interface JobContext {
  id: string;
  name: JobName;
  data: Record<string, unknown>;
  attemptsMade: number;
}

/** Runs one job with logging, correlation, payload validation and a time limit. */
export async function runJob(deps: WorkerDeps, job: JobContext): Promise<void> {
  const definition = JOBS[job.name];
  const tenantId = typeof job.data['tenantId'] === 'string' ? job.data['tenantId'] : null;
  const started = performance.now();
  await logContext.run({ requestId: `job-${job.id}`, tenantId, userId: null }, async () => {
    const fields = { job: job.name, attempt: job.attemptsMade + 1 };
    deps.logger.info('job.started', fields);
    try {
      const payload = definition.payload.parse(job.data);
      const process = deps.processors[job.name] as (p: unknown) => Promise<void>;
      await withTimeout(job.name, definition.timeoutMs, process(payload));
      const duration = Math.round(performance.now() - started);
      deps.metrics?.duration(job.name, duration, 'completed');
      deps.logger.info('job.completed', { ...fields, duration });
    } catch (error) {
      const duration = Math.round(performance.now() - started);
      deps.metrics?.duration(job.name, duration, 'failed');
      deps.logger.error('job.failed', { ...fields, duration, error });
      throw error;
    }
  });
}

/** Records the dead letter and runs the job's own fallback. */
export async function recordDeadLetter(
  deps: WorkerDeps,
  job: JobContext & { queue: string },
  error: Error,
): Promise<void> {
  const tenantId = typeof job.data['tenantId'] === 'string' ? job.data['tenantId'] : null;
  await deps.db.asPrivileged(() =>
    deps.db.query(
      `INSERT INTO dead_letters (tenant_id, queue, job_name, job_id, payload, error, attempts)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (queue, job_id) DO NOTHING`,
      [
        tenantId,
        job.queue,
        job.name,
        job.id,
        JSON.stringify(job.data),
        String(redact(error.message)),
        job.attemptsMade,
      ],
    ),
  );
  deps.logger.error('job.dead_letter', {
    job: job.name,
    jobId: job.id,
    attempts: job.attemptsMade,
  });
  await deps.onExhausted(job.name, job.data as Record<string, string | undefined>);
}

const contextOf = (job: Job): JobContext => ({
  id: job.id ?? 'unknown',
  name: job.name as JobName,
  data: job.data as Record<string, unknown>,
  attemptsMade: job.attemptsMade,
});

export interface RunningWorkers {
  /** Stops taking jobs and waits up to `graceMs` for the ones in progress. */
  close(graceMs?: number): Promise<void>;
}

export function startWorkers(
  deps: WorkerDeps,
  connection: ConnectionOptions,
  prefix = 'vetos',
): RunningWorkers {
  const workers = QUEUE_NAMES.map((queue) => {
    const worker = new Worker(queue, (job) => runJob(deps, contextOf(job)), {
      connection,
      prefix,
      concurrency: queue === 'reports' ? 2 : 20,
      settings: {
        backoffStrategy: (attemptsMade, _type, _err, job) =>
          job ? backoffDelay(JOBS[job.name as JobName], attemptsMade) : 0,
      },
    });
    worker.on('error', (error) => deps.logger.error('worker.error', { queue, error }));
    worker.on('failed', (job, error) => {
      if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
      recordDeadLetter(deps, { ...contextOf(job), queue }, error).catch((e) =>
        deps.logger.error('job.dead_letter_failed', { error: e }),
      );
    });
    return worker;
  });
  return {
    async close(graceMs = 30_000) {
      await Promise.race([
        Promise.all(workers.map((w) => w.close())),
        new Promise((r) => setTimeout(r, graceMs).unref()),
      ]);
    },
  };
}
