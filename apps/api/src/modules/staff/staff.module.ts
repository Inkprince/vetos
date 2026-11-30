import { Inject, Injectable, Module } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '@vetos/auth';
import { CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { AppError, zonedToUtc } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import {
  type ShiftInput,
  type StaffInput,
  type UnavailabilityInput,
  dateRangeSchema,
  shiftSchema,
  staffSchema,
  unavailabilitySchema,
} from '@vetos/validators';
import type { IdentityProvisionerPort } from '../../adapters/directory';
import { DateRangeInputType, ZodPipe } from '../../common/graphql';
import { Repository } from '../../common/repository';
import { CIPHER, DATABASE, IDENTITY } from '../../common/tokens';
import { AuditModule, AuditService } from '../audit/audit.module';
import { IdentityService } from '../tenancy/identity.service';
import { TenancyModule } from '../tenancy/tenancy.module';
import { TenancyService } from '../tenancy/tenancy.service';
import {
  PersonSummary,
  Shift,
  ShiftInputType,
  StaffInputType,
  StaffMember,
  Unavailability,
  UnavailabilityInputType,
} from './staff.types';

type StaffRow = Omit<StaffMember, 'email' | 'assignedClinicIds'> & {
  emailEnc: string;
  tenantId: string;
  authProviderId: string | null;
};

const STAFF = `SELECT u.id, u.tenant_id, u.auth_provider_id, u.full_name, u.role, u.email_enc, u.active, u.last_login_at,
  s.title, COALESCE(s.qualifications, '{}') AS qualifications, s.shift_preferences
  FROM users u LEFT JOIN staff_profiles s ON s.user_id = u.id`;
const SHIFT = `SELECT s.id, s.user_id, u.full_name AS user_name, u.role, s.start_time, s.end_time, s.notes
  FROM shifts s JOIN users u ON u.id = s.user_id`;

@Injectable()
export class StaffRepository extends Repository {
  people(ids: readonly string[]) {
    return this.byIds<PersonSummary>(
      ids,
      'SELECT id, full_name, role FROM users WHERE id = ANY($1::uuid[])',
    );
  }

  list(includeInactive: boolean): Promise<StaffRow[]> {
    return this.many(
      `${STAFF} WHERE u.role <> 'pet_owner' AND u.deleted_at IS NULL AND (u.active OR $1) ORDER BY u.full_name`,
      [includeInactive],
    );
  }

  find(id: string): Promise<StaffRow> {
    return this.required(
      'Staff member',
      `${STAFF} WHERE u.id = $1 AND u.role <> 'pet_owner' AND u.deleted_at IS NULL`,
      [id],
    );
  }

  vets(): Promise<PersonSummary[]> {
    return this.many(
      `SELECT id, full_name, role FROM users WHERE role = 'vet' AND active AND deleted_at IS NULL ORDER BY full_name`,
    );
  }

  async insert(o: {
    input: StaffInput;
    emailEnc: string;
    emailHash: string;
    subject: string | null;
  }): Promise<string> {
    const row = await this.first<{ id: string }>(
      `INSERT INTO users (tenant_id, org_id, role, full_name, email_enc, email_hash, auth_provider_id)
       SELECT t.id, t.org_id, $2, $3, $4, $5, $6 FROM tenants t WHERE t.id = $1 RETURNING id`,
      [this.db.tenantId, o.input.role, o.input.fullName, o.emailEnc, o.emailHash, o.subject],
    );
    return row.id;
  }

  async saveProfile(userId: string, input: StaffInput): Promise<void> {
    await this.db.query(
      `INSERT INTO staff_profiles (tenant_id, user_id, title, qualifications, shift_preferences)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id) DO UPDATE SET title = EXCLUDED.title,
         qualifications = EXCLUDED.qualifications, shift_preferences = EXCLUDED.shift_preferences`,
      [this.db.tenantId, userId, input.title, input.qualifications, input.shiftPreferences],
    );
  }

  async updateUser(
    id: string,
    o: { role: string; fullName: string; emailEnc: string; emailHash: string },
  ): Promise<void> {
    await this.required(
      'Staff member',
      `UPDATE users SET role = $2, full_name = $3, email_enc = $4, email_hash = $5
       WHERE id = $1 AND tenant_id = $6 AND deleted_at IS NULL RETURNING id`,
      [id, o.role, o.fullName, o.emailEnc, o.emailHash, this.db.tenantId],
    );
  }

  async setActive(id: string, active: boolean): Promise<void> {
    await this.required(
      'Staff member',
      'UPDATE users SET active = $2 WHERE id = $1 AND tenant_id = $3 RETURNING id',
      [id, active, this.db.tenantId],
    );
  }

  /** Assignment rows belong to the other clinic, so RLS hides them here. The ids passed in have
   *  already come through RLS, which is what makes this privileged read safe. */
  async privilegedAssignments(userIds: string[]): Promise<Map<string, string[]>> {
    const rows = await this.db.asPrivileged(() =>
      this.many<{ userId: string; tenantId: string }>(
        'SELECT user_id, tenant_id FROM user_clinic_assignments WHERE user_id = ANY($1::uuid[])',
        [userIds],
      ),
    );
    const byUser = new Map<string, string[]>();
    for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r.tenantId]);
    return byUser;
  }

  /** Assignments live in the other clinic's scope, so this writes with privilege after an org check. */
  privilegedSetAssignments(
    userId: string,
    homeTenantId: string,
    tenantIds: string[],
  ): Promise<void> {
    return this.db.asPrivileged(() =>
      this.db.transaction(async () => {
        await this.db.query('DELETE FROM user_clinic_assignments WHERE user_id = $1', [userId]);
        await this.db.query(
          `INSERT INTO user_clinic_assignments (tenant_id, user_id)
           SELECT t.id, $1 FROM tenants t
           WHERE t.id = ANY($2::uuid[]) AND t.id <> $3
             AND t.org_id = (SELECT org_id FROM tenants WHERE id = $3)`,
          [userId, tenantIds, homeTenantId],
        );
      }),
    );
  }

  shifts(from: Date, to: Date): Promise<Shift[]> {
    return this.many(
      `${SHIFT} WHERE s.start_time < $2 AND s.end_time > $1 ORDER BY s.start_time, u.full_name`,
      [from, to],
    );
  }

  async insertShift(userId: string, start: Date, end: Date, notes: string | null): Promise<Shift> {
    const row = await this.first<{ id: string }>(
      'INSERT INTO shifts (tenant_id, user_id, start_time, end_time, notes) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [this.db.tenantId, userId, start, end, notes],
    );
    return this.first<Shift>(`${SHIFT} WHERE s.id = $1`, [row.id]);
  }

  async deleteShift(id: string): Promise<void> {
    await this.required('Shift', 'DELETE FROM shifts WHERE id = $1 RETURNING id', [id]);
  }

  unavailability(from: string, to: string): Promise<Unavailability[]> {
    return this.many(
      `SELECT x.id, x.user_id, u.full_name AS user_name, x.from_date, x.to_date, x.reason
       FROM staff_unavailability x JOIN users u ON u.id = x.user_id
       WHERE x.from_date <= $2 AND x.to_date >= $1 ORDER BY x.from_date`,
      [from, to],
    );
  }

  isUnavailable(userId: string, date: string) {
    return this.one(
      'SELECT 1 FROM staff_unavailability WHERE user_id = $1 AND $2::date BETWEEN from_date AND to_date',
      [userId, date],
    );
  }

  async insertUnavailability(userId: string, i: UnavailabilityInput): Promise<Unavailability> {
    const row = await this.first<{ id: string }>(
      `INSERT INTO staff_unavailability (tenant_id, user_id, from_date, to_date, reason)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [this.db.tenantId, userId, i.from, i.to, i.reason],
    );
    return this.first(
      `SELECT x.id, x.user_id, u.full_name AS user_name, x.from_date, x.to_date, x.reason
       FROM staff_unavailability x JOIN users u ON u.id = x.user_id WHERE x.id = $1`,
      [row.id],
    );
  }

  async deleteUnavailability(id: string, onlyUserId: string | null): Promise<void> {
    await this.required(
      'Leave',
      'DELETE FROM staff_unavailability WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) RETURNING id',
      [id, onlyUserId],
    );
  }
}

@Injectable()
export class StaffService {
  constructor(
    @Inject(StaffRepository) private readonly repository: StaffRepository,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(TenancyService) private readonly tenancy: TenancyService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(IDENTITY) private readonly provisioner: IdentityProvisionerPort,
  ) {}

  private async present(rows: StaffRow[]): Promise<StaffMember[]> {
    const assignments = await this.repository.privilegedAssignments(rows.map((r) => r.id));
    return rows.map(({ emailEnc, ...rest }) => ({
      ...rest,
      email: this.cipher.decrypt(emailEnc),
      assignedClinicIds: assignments.get(rest.id) ?? [],
    }));
  }

  private async get(id: string): Promise<StaffMember> {
    const [member] = await this.present([await this.repository.find(id)]);
    if (!member) throw AppError.notFound('Staff member');
    return member;
  }

  async list(includeInactive = false): Promise<StaffMember[]> {
    return this.present(await this.repository.list(includeInactive));
  }

  vets(): Promise<PersonSummary[]> {
    return this.repository.vets();
  }

  async create(input: StaffInput): Promise<StaffMember> {
    const { orgId } = await this.tenancy.current();
    const tenantId = this.db.tenantId;
    const id = await this.db.transaction(async () => {
      const userId = await this.repository.insert({
        input,
        emailEnc: this.cipher.encrypt(input.email),
        emailHash: this.cipher.blindIndex(input.email),
        subject: null,
      });
      await this.repository.saveProfile(userId, input);
      await this.audit.record('create', 'staff', userId, { role: input.role });
      return userId;
    });
    // The first sign-in links the account by email, so a provisioning failure here is recoverable.
    await this.provisioner.provision({
      email: input.email,
      name: input.fullName,
      role: input.role,
      tenantId,
      orgId,
    });
    await this.repository.privilegedSetAssignments(id, tenantId, input.assignedTenantIds);
    return this.get(id);
  }

  async update(user: AuthUser, id: string, input: StaffInput): Promise<StaffMember> {
    const before = await this.repository.find(id);
    if (id === user.userId && input.role !== before.role) {
      throw AppError.validation('You cannot change your own role.', 'role');
    }
    await this.db.transaction(async () => {
      await this.repository.updateUser(id, {
        role: input.role,
        fullName: input.fullName,
        emailEnc: this.cipher.encrypt(input.email),
        emailHash: this.cipher.blindIndex(input.email),
      });
      await this.repository.saveProfile(id, input);
      await this.audit.record('update', 'staff', id, {
        role: { from: before.role, to: input.role },
        title: { from: before.title, to: input.title },
      });
    });
    await this.repository.privilegedSetAssignments(id, before.tenantId, input.assignedTenantIds);
    if (before.authProviderId) this.identity.forget(before.authProviderId);
    return this.get(id);
  }

  async setActive(user: AuthUser, id: string, active: boolean): Promise<StaffMember> {
    if (id === user.userId) throw AppError.validation('You cannot deactivate your own account.');
    const before = await this.repository.find(id);
    await this.db.transaction(async () => {
      await this.repository.setActive(id, active);
      await this.audit.record(active ? 'activate' : 'deactivate', 'staff', id);
    });
    if (before.authProviderId) {
      this.identity.forget(before.authProviderId);
      if (!active) await this.provisioner.deactivate(before.authProviderId);
    }
    return this.get(id);
  }

  private async bounds(range: { from: string; to: string }) {
    const { timezone } = await this.tenancy.current();
    return {
      start: zonedToUtc(range.from, '00:00', timezone),
      end: zonedToUtc(range.to, '23:59:59', timezone),
      timezone,
    };
  }

  async shifts(range: { from: string; to: string }): Promise<Shift[]> {
    const { start, end } = await this.bounds(range);
    return this.repository.shifts(start, end);
  }

  async createShift(input: ShiftInput): Promise<Shift> {
    const { timezone } = await this.tenancy.current();
    await this.repository.find(input.userId);
    if (await this.repository.isUnavailable(input.userId, input.date)) {
      throw AppError.validation('This person is on leave that day.', 'date');
    }
    return this.db.transaction(async () => {
      const shift = await this.repository.insertShift(
        input.userId,
        zonedToUtc(input.date, input.startTime, timezone),
        zonedToUtc(input.date, input.endTime, timezone),
        input.notes,
      );
      await this.audit.record('create', 'shift', shift.id, { date: input.date });
      return shift;
    });
  }

  async deleteShift(id: string): Promise<boolean> {
    await this.db.transaction(async () => {
      await this.repository.deleteShift(id);
      await this.audit.record('delete', 'shift', id);
    });
    return true;
  }

  unavailability(range: { from: string; to: string }): Promise<Unavailability[]> {
    return this.repository.unavailability(range.from, range.to);
  }

  async addUnavailability(user: AuthUser, input: UnavailabilityInput): Promise<Unavailability> {
    const userId = input.userId ?? user.userId;
    if (userId !== user.userId && !user.permissions.includes('roster:manage'))
      throw AppError.forbidden();
    await this.repository.find(userId);
    return this.db.transaction(async () => {
      const row = await this.repository.insertUnavailability(userId, input);
      await this.audit.record('create', 'unavailability', row.id, {
        from: input.from,
        to: input.to,
      });
      return row;
    });
  }

  async removeUnavailability(user: AuthUser, id: string): Promise<boolean> {
    await this.repository.deleteUnavailability(
      id,
      user.permissions.includes('roster:manage') ? null : user.userId,
    );
    return true;
  }
}

@Resolver(() => StaffMember)
export class StaffResolver {
  constructor(@Inject(StaffService) private readonly staff: StaffService) {}

  @RequirePermissions('staff:read')
  @Query(() => [StaffMember], { name: 'staff' })
  list(
    @Args('includeInactive', { type: () => Boolean, defaultValue: false }) includeInactive: boolean,
  ) {
    return this.staff.list(includeInactive);
  }

  @RequirePermissions('appointments:read')
  @Query(() => [PersonSummary])
  vets() {
    return this.staff.vets();
  }

  @RequirePermissions('staff:manage')
  @Mutation(() => StaffMember)
  createStaff(
    @Args('input', { type: () => StaffInputType }, new ZodPipe(staffSchema)) input: StaffInput,
  ) {
    return this.staff.create(input);
  }

  @RequirePermissions('staff:manage')
  @Mutation(() => StaffMember)
  updateStaff(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => StaffInputType }, new ZodPipe(staffSchema)) input: StaffInput,
  ) {
    return this.staff.update(user, id, input);
  }

  @RequirePermissions('staff:manage')
  @Mutation(() => StaffMember)
  setStaffActive(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => ID }) id: string,
    @Args('active', { type: () => Boolean }) active: boolean,
  ) {
    return this.staff.setActive(user, id, active);
  }

  @RequirePermissions('roster:read')
  @Query(() => [Shift])
  shifts(
    @Args('dateRange', { type: () => DateRangeInputType }, new ZodPipe(dateRangeSchema))
    range: {
      from: string;
      to: string;
    },
  ) {
    return this.staff.shifts(range);
  }

  @RequirePermissions('roster:manage')
  @Mutation(() => Shift)
  createShift(
    @Args('input', { type: () => ShiftInputType }, new ZodPipe(shiftSchema)) input: ShiftInput,
  ) {
    return this.staff.createShift(input);
  }

  @RequirePermissions('roster:manage')
  @Mutation(() => Boolean)
  deleteShift(@Args('id', { type: () => ID }) id: string) {
    return this.staff.deleteShift(id);
  }

  @RequirePermissions('roster:read')
  @Query(() => [Unavailability])
  unavailability(
    @Args('dateRange', { type: () => DateRangeInputType }, new ZodPipe(dateRangeSchema))
    range: {
      from: string;
      to: string;
    },
  ) {
    return this.staff.unavailability(range);
  }

  @RequirePermissions('roster:read')
  @Mutation(() => Unavailability)
  addUnavailability(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => UnavailabilityInputType }, new ZodPipe(unavailabilitySchema))
    input: UnavailabilityInput,
  ) {
    return this.staff.addUnavailability(user, input);
  }

  @RequirePermissions('roster:read')
  @Mutation(() => Boolean)
  removeUnavailability(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.staff.removeUnavailability(user, id);
  }
}

@Module({
  imports: [AuditModule, TenancyModule],
  providers: [StaffRepository, StaffService, StaffResolver],
  exports: [StaffRepository, StaffService],
})
export class StaffModule {}
