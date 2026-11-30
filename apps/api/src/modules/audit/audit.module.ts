import { Inject, Injectable, Module } from '@nestjs/common';
import { Args, Context, Field, ID, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { RequirePermissions } from '@vetos/auth/nest';
import type { Connection, PageArgs } from '@vetos/utils';
import { redact } from '@vetos/utils/server';
import { ConnectionOf, JsonScalar, PaginationInput } from '../../common/graphql';
import { Repository } from '../../common/repository';
import { requestContext } from '../../common/request-context';

@ObjectType()
export class AuditLog {
  @Field(() => ID) id: string;
  @Field(() => String) actorName: string;
  @Field(() => String) action: string;
  @Field(() => String) entityType: string;
  @Field(() => ID, { nullable: true }) entityId: string | null;
  @Field(() => JsonScalar) diff: object;
  @Field(() => Date) createdAt: Date;
}

@ObjectType()
export class AuditLogConnection extends ConnectionOf(AuditLog, 'AuditLog') {}

@Injectable()
export class AuditRepository extends Repository {
  async insert(e: {
    userId: string | null;
    actorName: string;
    action: string;
    entityType: string;
    entityId: string | null;
    diff: object;
    requestId: string | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_logs (tenant_id, user_id, actor_name, action, entity_type, entity_id, diff, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        this.db.tenantId,
        e.userId,
        e.actorName,
        e.action,
        e.entityType,
        e.entityId,
        JSON.stringify(e.diff),
        e.requestId,
      ],
    );
  }

  list(
    f: { entityType?: string | null; entityId?: string | null; search?: string | null },
    page: PageArgs,
  ) {
    const where: string[] = [];
    const params: string[] = [];
    const add = (sql: string, value: string) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (f.entityType) add('entity_type = ?', f.entityType);
    if (f.entityId) add('entity_id = ?::uuid', f.entityId);
    if (f.search) add(`actor_name ILIKE '%' || ? || '%'`, f.search);
    return this.page<AuditLog>(
      {
        select: 'id, actor_name, action, entity_type, entity_id, diff, created_at',
        from: 'audit_logs',
        where,
        params,
        sort: { expression: 'created_at', cast: 'timestamptz', direction: 'DESC' },
        idColumn: 'id',
      },
      page,
    );
  }
}

@Injectable()
export class AuditService {
  constructor(@Inject(AuditRepository) private readonly repository: AuditRepository) {}

  /** Called inside the transaction it describes, so an action and its trail commit together. */
  async record(
    action: string,
    entityType: string,
    entityId: string | null,
    diff: object = {},
  ): Promise<void> {
    const { user, requestId } = requestContext;
    await this.repository.insert({
      userId: user?.userId ?? null,
      actorName: user?.name ?? 'System',
      action,
      entityType,
      entityId,
      diff: redact(diff) as object,
      requestId,
    });
  }

  /** Names the fields that changed, with values only for those that are not sensitive. */
  static diff(before: object, after: object): Record<string, { from: unknown; to: unknown }> {
    const old = before as Record<string, unknown>;
    const out: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, to] of Object.entries(after)) {
      if (to === undefined) continue;
      if (JSON.stringify(old[key]) !== JSON.stringify(to))
        out[key] = { from: old[key] ?? null, to };
    }
    return out;
  }

  list(
    filter: { entityType?: string | null; entityId?: string | null; search?: string | null },
    page: PageArgs,
  ): Promise<Connection<AuditLog>> {
    return this.repository.list(filter, page);
  }
}

@Resolver(() => AuditLog)
export class AuditResolver {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @RequirePermissions('audit:read')
  @Query(() => AuditLogConnection)
  auditLogs(
    @Args('entityType', { type: () => String, nullable: true }) entityType: string | null,
    @Args('entityId', { type: () => ID, nullable: true }) entityId: string | null,
    @Args('search', { type: () => String, nullable: true }) search: string | null,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
    @Context() _context: unknown,
  ) {
    return this.audit.list({ entityType, entityId, search }, pagination ?? {});
  }
}

@Module({ providers: [AuditRepository, AuditService, AuditResolver], exports: [AuditService] })
export class AuditModule {}
