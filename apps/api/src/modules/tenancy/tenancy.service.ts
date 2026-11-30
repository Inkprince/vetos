import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '@vetos/auth';
import { Database } from '@vetos/db';
import {
  AppError,
  type ClinicSettings,
  DEFAULT_SETTINGS,
  type GroupSettings,
  type SettingKey,
  resolveSettings,
  settingSource,
} from '@vetos/utils';
import type {
  ClinicSettingsInput,
  CreateTenantInput,
  GroupSettingsInput,
  UpdateTenantInput,
} from '@vetos/validators';
import { DATABASE } from '../../common/tokens';
import { AuditService } from '../audit/audit.module';
import { IdentityService } from './identity.service';
import { TenancyRepository } from './tenancy.repository';
import type { Clinic, Me, PublicClinic, ResolvedSetting } from './tenancy.types';

const DEFAULT_BRANDING = { primaryColour: '#0f6b5c', logoUrl: null, tagline: null };

@Injectable()
export class TenancyService {
  constructor(
    @Inject(TenancyRepository) private readonly repository: TenancyRepository,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  async me(user: AuthUser): Promise<Me> {
    const clinics = await this.repository.privilegedAccessibleClinics(user);
    return {
      id: user.userId,
      name: user.name ?? '',
      role: user.role,
      permissions: user.permissions,
      orgId: user.orgId,
      clinic: clinics.find((c) => c.id === user.activeTenantId) ?? null,
      clinics,
    };
  }

  current(): Promise<Clinic> {
    return this.repository.current();
  }

  async settings(): Promise<ClinicSettings> {
    const { group, tenant } = await this.repository.settings();
    return resolveSettings(group, tenant);
  }

  async describeSettings(): Promise<ResolvedSetting[]> {
    const { group, tenant } = await this.repository.settings();
    const resolved = resolveSettings(group, tenant);
    return (Object.keys(DEFAULT_SETTINGS) as SettingKey[]).map((key) => ({
      key,
      value: resolved[key],
      source: settingSource(key, group, tenant),
      locked: group.locked?.includes(key) ?? false,
    }));
  }

  async updateSettings(
    patch: ClinicSettingsInput,
    reset: SettingKey[],
  ): Promise<ResolvedSetting[]> {
    await this.db.transaction(async () => {
      const { group, tenant } = await this.repository.settings();
      const locked = Object.keys(patch).filter((k) => group.locked?.includes(k as SettingKey));
      if (locked.length) {
        throw AppError.validation(
          locked.map((field) => ({ field, message: 'This setting is managed by your group.' })),
        );
      }
      const next = { ...tenant, ...patch } as Partial<ClinicSettings>;
      for (const key of reset) delete next[key];
      await this.repository.saveTenantConfig(next);
      await this.audit.record(
        'update',
        'clinic_settings',
        this.db.tenantId,
        AuditService.diff(tenant, next),
      );
    });
    return this.describeSettings();
  }

  async updateClinic(patch: UpdateTenantInput): Promise<Clinic> {
    return this.db.transaction(async () => {
      const before = await this.repository.current();
      const after = await this.repository.updateClinic(this.db.tenantId, {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
        ...(patch.phone !== undefined ? { phone: patch.phone ?? null } : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.branding ? { branding: patch.branding } : {}),
      });
      await this.audit.record('update', 'clinic', after.id, AuditService.diff(before, patch));
      return after;
    });
  }

  async publicClinic(slug: string): Promise<PublicClinic> {
    const clinic = await this.repository.privilegedPublicClinic(slug);
    if (!clinic) throw AppError.notFound('Clinic');
    return this.toPublic(clinic);
  }

  async publicClinics(): Promise<PublicClinic[]> {
    return (await this.repository.privilegedPublicClinics()).map((c) => this.toPublic(c));
  }

  private toPublic(c: Clinic & { group: GroupSettings }): PublicClinic {
    return {
      id: c.id,
      name: c.name,
      slug: c.slug,
      branding: { ...DEFAULT_BRANDING, ...c.branding },
      timezone: c.timezone,
      phone: c.phone,
      address: c.address,
      openingHours: resolveSettings(c.group, c.tenantConfig).openingHours,
    };
  }

  /** Group admins act on their own organisation; a super admin names one. */
  private orgFor(user: AuthUser, requested: string | null): string {
    if (user.role === 'super_admin') {
      const orgId = requested ?? user.orgId;
      if (!orgId) throw AppError.validation('Choose an organisation.', 'orgId');
      return orgId;
    }
    if (!user.orgId || (requested && requested !== user.orgId)) throw AppError.forbidden();
    return user.orgId;
  }

  organisation(user: AuthUser, orgId: string | null) {
    return this.repository.privilegedOrganisation(this.orgFor(user, orgId));
  }

  orgClinics(user: AuthUser, orgId: string | null): Promise<Clinic[]> {
    return this.repository.privilegedClinicsOfOrg(this.orgFor(user, orgId));
  }

  async updateGroupSettings(user: AuthUser, orgId: string | null, input: GroupSettingsInput) {
    const id = this.orgFor(user, orgId);
    return this.repository.privilegedSaveGroupSettings(id, input as GroupSettings);
  }

  async createClinic(
    user: AuthUser,
    orgId: string | null,
    input: CreateTenantInput,
  ): Promise<Clinic> {
    const clinic = await this.repository.privilegedCreateClinic(this.orgFor(user, orgId), {
      name: input.name,
      slug: input.slug,
      timezone: input.timezone,
      phone: input.phone ?? null,
      address: input.address ?? null,
      branding: input.branding ?? DEFAULT_BRANDING,
    });
    await this.db.asTenant(clinic.id, () => this.audit.record('create', 'clinic', clinic.id));
    return clinic;
  }

  async setClinicStatus(
    user: AuthUser,
    id: string,
    status: 'active' | 'suspended',
  ): Promise<Clinic> {
    const clinic = await this.repository.privilegedSetStatus(
      id,
      user.role === 'super_admin' ? null : user.orgId,
      status,
    );
    await this.db.asTenant(id, () =>
      this.audit.record(status === 'active' ? 'activate' : 'suspend', 'clinic', id),
    );
    // Suspension takes effect on the next request, not when a cache entry happens to expire.
    this.identity.forget();
    return clinic;
  }

  organisations() {
    return this.repository.privilegedOrganisations();
  }

  createOrganisation(name: string, tier: string) {
    if (!name.trim()) throw AppError.validation('Name is required.', 'name');
    if (!['standard', 'professional', 'enterprise'].includes(tier)) {
      throw AppError.validation('Choose a subscription tier.', 'subscriptionTier');
    }
    return this.repository.privilegedCreateOrganisation(name.trim(), tier);
  }

  sessions(user: AuthUser) {
    return this.repository.privilegedSessions(user.userId, user.sessionKey);
  }

  async revokeOtherSessions(user: AuthUser): Promise<number> {
    const count = await this.repository.privilegedRevokeOthers(user.userId, user.sessionKey);
    this.identity.forget(user.sub);
    return count;
  }
}
