import { type ConnectionOptions, Queue } from 'bullmq';
import { JOBS, JOB_NAMES, type JobName, type JobPayload, SCHEDULES } from './definitions';
import type { EnqueueOptions, JobQueuePort } from './ports';

export const QUEUE_NAMES = [...new Set(JOB_NAMES.map((n) => JOBS[n].queue))];

export interface QueueStats {
  queue: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

export class BullJobQueue implements JobQueuePort {
  private readonly queues: Map<string, Queue>;

  constructor(connection: ConnectionOptions, prefix = 'vetos') {
    this.queues = new Map(
      QUEUE_NAMES.map((name) => {
        const queue = new Queue(name, { connection, prefix });
        queue.on('error', () => undefined);
        return [name, queue];
      }),
    );
  }

  private queueFor(name: JobName): Queue {
    const queue = this.queues.get(JOBS[name].queue);
    if (!queue) throw new Error(`No queue for job ${name}`);
    return queue;
  }

  async enqueue<N extends JobName>(
    name: N,
    payload: JobPayload<N>,
    o: EnqueueOptions = {},
  ): Promise<void> {
    const definition = JOBS[name];
    await this.queueFor(name).add(name, definition.payload.parse(payload), {
      attempts: definition.attempts,
      backoff: { type: 'custom' },
      removeOnComplete: { age: 24 * 3600, count: 5_000 },
      removeOnFail: { age: 7 * 24 * 3600 },
      // BullMQ reserves ":" in custom ids.
      ...(o.jobId ? { jobId: o.jobId.replaceAll(':', '-') } : {}),
      ...(o.delayMs ? { delay: o.delayMs } : {}),
    });
  }

  /** Idempotent: every instance may call this on boot. */
  async installSchedules(): Promise<void> {
    for (const { name, pattern } of SCHEDULES) {
      await this.queueFor(name).upsertJobScheduler(
        name,
        { pattern },
        {
          name,
          data: {},
          opts: {
            attempts: JOBS[name].attempts,
            backoff: { type: 'custom' },
            removeOnComplete: 200,
            removeOnFail: { age: 7 * 24 * 3600 },
          },
        },
      );
    }
  }

  async stats(): Promise<QueueStats[]> {
    return Promise.all(
      [...this.queues].map(async ([queue, q]) => {
        const c = await q.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
        return {
          queue,
          waiting: c['waiting'] ?? 0,
          active: c['active'] ?? 0,
          delayed: c['delayed'] ?? 0,
          failed: c['failed'] ?? 0,
          completed: c['completed'] ?? 0,
        };
      }),
    );
  }

  async close(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }
}

/** Records jobs instead of running them. For tests and for processes without Redis. */
export class RecordingJobQueue implements JobQueuePort {
  readonly jobs: { name: JobName; payload: unknown; jobId?: string }[] = [];

  async enqueue<N extends JobName>(
    name: N,
    payload: JobPayload<N>,
    o: EnqueueOptions = {},
  ): Promise<void> {
    if (o.jobId && this.jobs.some((j) => j.jobId === o.jobId)) return;
    this.jobs.push({
      name,
      payload: JOBS[name].payload.parse(payload),
      ...(o.jobId ? { jobId: o.jobId } : {}),
    });
  }

  named(name: JobName) {
    return this.jobs.filter((j) => j.name === name);
  }
}
