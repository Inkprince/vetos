import { Inject, Injectable, Module } from '@nestjs/common';
import { Args, Field, ID, Int, Mutation, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { RequirePermissions } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { JOBS, type JobName, type JobQueuePort, type QueueStats } from '@vetos/jobs';
import { AppError } from '@vetos/utils';
import { Repository } from '../../common/repository';
import { DATABASE, JOB_QUEUE, QUEUE_STATS } from '../../common/tokens';
import { AuditModule, AuditService } from '../audit/audit.module';

@ObjectType()
export class QueueStatistics {
  @Field(() => String) queue: string;
  @Field(() => Int) waiting: number;
  @Field(() => Int) active: number;
  @Field(() => Int) delayed: number;
  @Field(() => Int) failed: number;
  @Field(() => Int) completed: number;
}

@ObjectType()
export class DeadLetter {
  @Field(() => ID) id: string;
  @Field(() => String) jobName: string;
  @Field(() => String) error: string;
  @Field(() => Int) attempts: number;
  @Field(() => Date) createdAt: Date;
  @Field(() => Date, { nullable: true }) resolvedAt: Date | null;
  payload: object;
}

const DEAD = 'id, job_name, error, attempts, created_at, resolved_at, payload';

@Injectable()
export class JobsRepository extends Repository {
  list(): Promise<DeadLetter[]> {
    return this.many(
      `SELECT ${DEAD} FROM dead_letters ORDER BY resolved_at NULLS FIRST, created_at DESC LIMIT 100`,
    );
  }

  resolve(id: string): Promise<DeadLetter> {
    return this.required(
      'Job',
      `UPDATE dead_letters SET resolved_at = now() WHERE id = $1 AND resolved_at IS NULL RETURNING ${DEAD}`,
      [id],
    );
  }

  async reopenNotification(id: string): Promise<void> {
    await this.db.query(
      `UPDATE notifications SET status = 'pending' WHERE id = $1 AND status = 'failed'`,
      [id],
    );
  }

  async reopenAttachment(id: string): Promise<void> {
    await this.db.query(
      `UPDATE attachments SET status = 'scanning' WHERE id = $1 AND status = 'failed'`,
      [id],
    );
  }
}

@Injectable()
export class JobsService {
  constructor(
    @Inject(JobsRepository) private readonly repository: JobsRepository,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
    @Inject(QUEUE_STATS) private readonly statistics: () => Promise<QueueStats[]>,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  stats() {
    return this.statistics();
  }

  deadLetters() {
    return this.repository.list();
  }

  /** Puts the work back on the queue under a new id; idempotent processors make that safe. */
  async retry(id: string): Promise<DeadLetter> {
    return this.db.transaction(async () => {
      const letter = await this.repository.resolve(id);
      if (!(letter.jobName in JOBS)) throw AppError.validation('This job type no longer exists.');
      const payload = letter.payload as Record<string, string>;
      if (payload['notificationId'])
        await this.repository.reopenNotification(payload['notificationId']);
      if (payload['attachmentId']) await this.repository.reopenAttachment(payload['attachmentId']);
      await this.audit.record('retry', 'job', id, { job: letter.jobName });
      await this.db.afterCommit(() =>
        this.queue.enqueue(letter.jobName as JobName, payload as never, { jobId: `retry-${id}` }),
      );
      return letter;
    });
  }

  async dismiss(id: string): Promise<DeadLetter> {
    return this.db.transaction(async () => {
      const letter = await this.repository.resolve(id);
      await this.audit.record('dismiss', 'job', id, { job: letter.jobName });
      return letter;
    });
  }
}

@Resolver()
export class JobsResolver {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  @RequirePermissions('jobs:manage')
  @Query(() => [QueueStatistics])
  queueStatistics() {
    return this.jobs.stats();
  }

  @RequirePermissions('jobs:manage')
  @Query(() => [DeadLetter])
  deadLetters() {
    return this.jobs.deadLetters();
  }

  @RequirePermissions('jobs:manage')
  @Mutation(() => DeadLetter)
  retryDeadLetter(@Args('id', { type: () => ID }) id: string) {
    return this.jobs.retry(id);
  }

  @RequirePermissions('jobs:manage')
  @Mutation(() => DeadLetter)
  dismissDeadLetter(@Args('id', { type: () => ID }) id: string) {
    return this.jobs.dismiss(id);
  }
}

@Module({ imports: [AuditModule], providers: [JobsRepository, JobsService, JobsResolver] })
export class JobsModule {}
