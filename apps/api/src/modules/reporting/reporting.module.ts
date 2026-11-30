import { Inject, Injectable, Module } from '@nestjs/common';
import { Args, ID, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { type AuthUser, isGroupRole } from '@vetos/auth';
import { CrossTenant, CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import {
  type JobQueuePort,
  type ReportBuilderPort,
  type StoragePort,
  reportPdf,
} from '@vetos/jobs';
import { AppError, formatMoney, titleCase, toCsv } from '@vetos/utils';
import {
  type DateRangeInput,
  type ReportRequestInput,
  dateRangeSchema,
  reportRequestSchema,
} from '@vetos/validators';
import type { Redis } from 'ioredis';
import { DateRangeInputType, ZodPipe } from '../../common/graphql';
import { cached } from '../../common/rate-limit';
import { DATABASE, JOB_QUEUE, REDIS, STORAGE } from '../../common/tokens';
import { type ReportScope, ReportingRepository } from './reporting.repository';
import {
  ClinicDashboard,
  GroupDashboard,
  ReportExport,
  ReportRequestInputType,
} from './reporting.types';

const CACHE_SECONDS = 60;
const percent = (v: number) => `${(v * 100).toFixed(1)}%`;

@Injectable()
export class ReportingService implements ReportBuilderPort {
  constructor(
    @Inject(ReportingRepository) private readonly repository: ReportingRepository,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
    @Inject(STORAGE) private readonly storage: StoragePort,
  ) {}

  async clinic(user: AuthUser, clinicId: string, range: DateRangeInput): Promise<ClinicDashboard> {
    const scope: ReportScope = { tenantIds: [clinicId], ...range };
    const load = async (): Promise<ClinicDashboard> => {
      const totals = await this.repository.totals(scope);
      return {
        clinicId,
        ...totals,
        daily: await this.repository.daily(scope),
        byType: await this.repository.byType(scope),
        staff: await this.repository.staff(scope),
      };
    };
    const key = `report:clinic:${clinicId}:${range.from}:${range.to}`;
    if (!isGroupRole(user.role)) {
      if (clinicId !== this.db.tenantId)
        throw AppError.forbidden('You do not have access to this clinic.');
      return cached(this.redis, key, CACHE_SECONDS, load);
    }
    await this.assertOrgClinics(user, [clinicId]);
    // Inside the clinic's own RLS scope even for group admins: privilege only where it is needed.
    return cached(this.redis, key, CACHE_SECONDS, () => this.db.asTenant(clinicId, load));
  }

  private async assertOrgClinics(user: AuthUser, ids: string[]): Promise<void> {
    if (user.role === 'super_admin') return;
    if (!user.orgId) throw AppError.forbidden();
    const { orgId } = user;
    const allowed = new Set(
      (await this.db.asPrivileged(() => this.repository.orgTenants(orgId))).map((t) => t.id),
    );
    if (!ids.every((id) => allowed.has(id)))
      throw AppError.forbidden('You do not have access to this clinic.');
  }

  async group(user: AuthUser, orgId: string, range: DateRangeInput): Promise<GroupDashboard> {
    if (user.role !== 'super_admin' && user.orgId !== orgId) throw AppError.forbidden();
    return cached(
      this.redis,
      `report:group:${orgId}:${range.from}:${range.to}`,
      CACHE_SECONDS,
      () =>
        this.db.asPrivileged(async () => {
          const tenants = await this.repository.orgTenants(orgId);
          const scope: ReportScope = { tenantIds: tenants.map((t) => t.id), ...range };
          const clinics = await this.repository.comparison(scope);
          return {
            orgId,
            clinics,
            revenueCents: clinics.reduce((n, c) => n + c.revenueCents, 0),
            appointments: clinics.reduce((n, c) => n + c.appointments, 0),
            daily: await this.repository.daily(scope),
            busiestDays: await this.repository.busiestDays(scope),
            topServices: await this.repository.topServices(scope),
          };
        }),
    );
  }

  async request(user: AuthUser, input: ReportRequestInput): Promise<ReportExport> {
    const { orgId } = user;
    if (!orgId) throw AppError.validation('Reports belong to an organisation.');
    const group = isGroupRole(user.role);
    let tenantIds: string[];
    if (group) {
      const all = (await this.db.asPrivileged(() => this.repository.orgTenants(orgId))).map(
        (t) => t.id,
      );
      tenantIds = input.tenantIds?.length ? input.tenantIds : all;
      await this.assertOrgClinics(user, tenantIds);
    } else {
      tenantIds = [this.db.tenantId];
      if (input.tenantIds?.some((id) => id !== this.db.tenantId)) throw AppError.forbidden();
    }
    const created = await this.db.asPrivileged(() =>
      this.repository.insertExport({
        orgId,
        tenantId: group ? null : (tenantIds[0] ?? null),
        userId: user.userId,
        kind: input.kind,
        format: input.format,
        params: { from: input.from, to: input.to, tenantIds },
      }),
    );
    await this.queue.enqueue(
      'report.generate',
      { exportId: created.id },
      { jobId: `report-${created.id}` },
    );
    return created;
  }

  exports(user: AuthUser): Promise<ReportExport[]> {
    return this.db.asPrivileged(() => this.repository.exports(user.userId));
  }

  downloadUrl(e: ReportExport): Promise<string | null> {
    if (e.status !== 'ready' || !e.fileKey) return Promise.resolve(null);
    const type = e.format === 'csv' ? 'text/csv' : 'application/pdf';
    return this.storage.signDownload(e.fileKey, `${e.kind}-report.${e.format}`, type);
  }

  private async tabulate(
    kind: string,
    scope: ReportScope,
  ): Promise<{ headers: string[]; rows: string[][] }> {
    switch (kind) {
      case 'revenue': {
        const rows = await this.repository.revenueRows(scope);
        return {
          headers: ['Clinic', 'Date', 'Method', 'Amount'],
          rows: rows.map((r) => [r.clinic, r.day, titleCase(r.method), formatMoney(r.amountCents)]),
        };
      }
      case 'appointments': {
        const rows = await this.repository.appointmentRows(scope);
        return {
          headers: ['Clinic', 'Date', 'Type', 'Status', 'Vet', 'Source'],
          rows: rows.map((r) => [
            r.clinic,
            r.day,
            titleCase(r.type),
            titleCase(r.status),
            r.vet,
            titleCase(r.source),
          ]),
        };
      }
      case 'outstanding': {
        const rows = await this.repository.outstandingRows(scope);
        return {
          headers: ['Clinic', 'Invoice', 'Owner', 'Issued', 'Due', 'Balance'],
          rows: rows.map((r) => [
            r.clinic,
            r.number,
            r.owner,
            r.issuedOn,
            r.dueDate,
            formatMoney(r.balanceCents),
          ]),
        };
      }
      case 'staff_utilisation': {
        const rows = await this.repository.staff(scope);
        return {
          headers: ['Vet', 'Rostered hours', 'Booked hours', 'Utilisation'],
          rows: rows.map((r) => [
            r.name,
            (r.rosteredMinutes / 60).toFixed(1),
            (r.bookedMinutes / 60).toFixed(1),
            percent(r.utilisation),
          ]),
        };
      }
      default:
        throw new Error(`Unknown report kind ${kind}`);
    }
  }

  /** Runs in the worker. The stored clinic list was authorised when the report was requested. */
  build(exportId: string): Promise<void> {
    return this.db.asPrivileged(async () => {
      const e = await this.repository.findExport(exportId);
      if (e.status === 'ready') return;
      const p = e.params as { from: string; to: string; tenantIds: string[] };
      const table = await this.tabulate(e.kind, p);
      const content =
        e.format === 'csv'
          ? Buffer.from(`\uFEFF${toCsv(table.headers, table.rows)}`, 'utf8')
          : await reportPdf({
              title: `${titleCase(e.kind)} report`,
              subtitle: `${p.from} to ${p.to}`,
              ...table,
            });
      const key = `reports/${e.orgId}/${e.id}.${e.format}`;
      await this.storage.write(key, content, e.format === 'csv' ? 'text/csv' : 'application/pdf');
      await this.repository.finishExport(exportId, 'ready', key, null);
    });
  }

  fail(exportId: string, message: string): Promise<void> {
    return this.db.asPrivileged(() =>
      this.repository.finishExport(exportId, 'failed', null, message),
    );
  }
}

@Resolver(() => ReportExport)
export class ReportingResolver {
  constructor(@Inject(ReportingService) private readonly reporting: ReportingService) {}

  @RequirePermissions('reports:read')
  @CrossTenant()
  @Query(() => ClinicDashboard)
  clinicDashboard(
    @CurrentUser() user: AuthUser,
    @Args('clinicId', { type: () => ID }) clinicId: string,
    @Args('dateRange', { type: () => DateRangeInputType }, new ZodPipe(dateRangeSchema))
    range: DateRangeInput,
  ) {
    return this.reporting.clinic(user, clinicId, range);
  }

  @RequirePermissions('reports:group')
  @CrossTenant()
  @Query(() => GroupDashboard)
  groupDashboard(
    @CurrentUser() user: AuthUser,
    @Args('orgId', { type: () => ID }) orgId: string,
    @Args('dateRange', { type: () => DateRangeInputType }, new ZodPipe(dateRangeSchema))
    range: DateRangeInput,
  ) {
    return this.reporting.group(user, orgId, range);
  }

  @RequirePermissions('reports:read')
  @CrossTenant()
  @Mutation(() => ReportExport)
  requestReport(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => ReportRequestInputType }, new ZodPipe(reportRequestSchema))
    input: ReportRequestInput,
  ) {
    return this.reporting.request(user, input);
  }

  @RequirePermissions('reports:read')
  @CrossTenant()
  @Query(() => [ReportExport])
  reportExports(@CurrentUser() user: AuthUser) {
    return this.reporting.exports(user);
  }

  @ResolveField(() => String, { nullable: true })
  downloadUrl(@Parent() e: ReportExport) {
    return this.reporting.downloadUrl(e);
  }
}

@Module({
  providers: [ReportingRepository, ReportingService, ReportingResolver],
  exports: [ReportingService],
})
export class ReportingModule {}
