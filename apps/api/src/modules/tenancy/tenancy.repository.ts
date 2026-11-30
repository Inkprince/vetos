import { Injectable } from '@nestjs/common';
import type { AuthClaims } from '@vetos/auth';
import type { ClinicSettings, GroupSettings } from '@vetos/utils';
import { Repository } from '../../common/repository';
import type { Clinic, Organisation, OrganisationSummary, UserSession } from './tenancy.types';

const CLINIC =
  't.id, t.org_id, t.name, t.slug, t.status, t.branding, t.timezone, t.phone, t.address, t.tenant_config';

export interface UserRow {
  id: string;
  tenantId: string | null;
  orgId: string | null;
  role: string;
  fullName: string;
  active: boolean;
  tenantStatus: string | null;
}

const USER = `SELECT u.id, u.tenant_id, u.org_id, u.role, u.full_name,
  u.active AND u.deleted_at IS NULL AS active, t.status AS tenant_status
  FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id`;

/** Identity, sessions and clinics. Methods named `privileged*` run before a tenant is known. */
@Injectable()
export class TenancyRepository extends Repository {
  privilegedUserBySubject(subject: string): Promise<UserRow | null> {
    return this.db.asPrivileged(() =>
      this.one<UserRow>(`${USER} WHERE u.auth_provider_id = $1`, [subject]),
    );
  }

  /** Links an invited person's first sign-in. Only a row with no identity yet can be claimed. */
  privilegedClaimInvite(claims: AuthClaims, emailHash: string): Promise<UserRow | null> {
    return this.db.asPrivileged(() =>
      this.db.transaction(async () => {
        const row = await this.one<{ id: string }>(
          `UPDATE users SET auth_provider_id = $1
           WHERE auth_provider_id IS NULL AND deleted_at IS NULL AND email_hash = $2 AND role = $3
             AND tenant_id IS NOT DISTINCT FROM $4::uuid RETURNING id`,
          [claims.sub, emailHash, claims.role, claims.tenantId],
        );
        return row ? this.one<UserRow>(`${USER} WHERE u.id = $1`, [row.id]) : null;
      }),
    );
  }

  createPetOwner(o: {
    tenantId: string;
    subject: string;
    name: string;
    emailEnc: string;
    emailHash: string;
  }): Promise<UserRow | null> {
    return this.db.asTenant(o.tenantId, () =>
      this.db.transaction(async () => {
        const user = await this.one<{ id: string }>(
          `INSERT INTO users (tenant_id, org_id, auth_provider_id, role, full_name, email_enc, email_hash)
           SELECT t.id, t.org_id, $2, 'pet_owner', $3, $4, $5 FROM tenants t WHERE t.id = $1
           ON CONFLICT (auth_provider_id) DO NOTHING RETURNING id`,
          [o.tenantId, o.subject, o.name, o.emailEnc, o.emailHash],
        );
        if (user)
          await this.db.query('INSERT INTO owners (tenant_id, user_id) VALUES ($1, $2)', [
            o.tenantId,
            user.id,
          ]);
        return this.one<UserRow>(`${USER} WHERE u.auth_provider_id = $1`, [o.subject]);
      }),
    );
  }

  /** Records the session and reports whether it is new or has been revoked. */
  privilegedTouchSession(
    userId: string,
    key: string,
    device: string,
  ): Promise<{ revoked: boolean; isNew: boolean }> {
    return this.db.asPrivileged(async () => {
      const row = await this.first<{ revoked: boolean; isNew: boolean }>(
        `INSERT INTO user_sessions (user_id, session_key, device) VALUES ($1, $2, $3)
         ON CONFLICT (session_key) DO UPDATE SET last_seen_at = now()
         RETURNING revoked_at IS NOT NULL OR user_id <> $1 AS revoked, (xmax = 0) AS is_new`,
        [userId, key, device],
      );
      if (row.isNew)
        await this.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
      return row;
    });
  }

  privilegedRevokeOthers(userId: string, keepKey: string): Promise<number> {
    return this.db.asPrivileged(async () => {
      const rows = await this.db.query(
        `UPDATE user_sessions SET revoked_at = now()
         WHERE user_id = $1 AND session_key <> $2 AND revoked_at IS NULL RETURNING id`,
        [userId, keepKey],
      );
      return rows.length;
    });
  }

  privilegedSessions(userId: string, currentKey: string): Promise<UserSession[]> {
    return this.db.asPrivileged(() =>
      this.many<UserSession>(
        `SELECT id, device, last_seen_at, created_at, session_key = $2 AS current FROM user_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND last_seen_at > now() - interval '8 days'
         ORDER BY last_seen_at DESC`,
        [userId, currentKey],
      ),
    );
  }

  privilegedSettings(
    tenantId: string,
  ): Promise<{ group: GroupSettings; tenant: Partial<ClinicSettings> } | null> {
    return this.db.asPrivileged(() =>
      this.one(
        `SELECT o.settings AS "group", t.tenant_config AS tenant
         FROM tenants t JOIN organisations o ON o.id = t.org_id WHERE t.id = $1`,
        [tenantId],
      ),
    );
  }

  /** The clinics a person may act in. Suspended clinics are left out. */
  privilegedAccessibleClinics(u: {
    userId: string;
    role: string;
    orgId: string | null;
  }): Promise<Clinic[]> {
    return this.db.asPrivileged(() =>
      this.many<Clinic>(
        `SELECT ${CLINIC} FROM tenants t
         WHERE t.status = 'active' AND (
           $2 = 'super_admin'
           OR ($2 = 'group_admin' AND t.org_id = $3::uuid)
           OR ($2 NOT IN ('super_admin', 'group_admin') AND (
             EXISTS (SELECT 1 FROM users u WHERE u.id = $1 AND u.tenant_id = t.id)
             OR EXISTS (SELECT 1 FROM user_clinic_assignments a WHERE a.user_id = $1 AND a.tenant_id = t.id))))
         ORDER BY t.name`,
        [u.userId, u.role, u.orgId],
      ),
    );
  }

  privilegedClinicsOfOrg(orgId: string): Promise<Clinic[]> {
    return this.db.asPrivileged(() =>
      this.many<Clinic>(`SELECT ${CLINIC} FROM tenants t WHERE t.org_id = $1 ORDER BY t.name`, [
        orgId,
      ]),
    );
  }

  privilegedPublicClinic(slug: string) {
    return this.db.asPrivileged(() =>
      this.one<Clinic & { group: GroupSettings }>(
        `SELECT ${CLINIC}, o.settings AS "group" FROM tenants t JOIN organisations o ON o.id = t.org_id
         WHERE t.slug = $1 AND t.status = 'active'`,
        [slug],
      ),
    );
  }

  privilegedPublicClinics(): Promise<(Clinic & { group: GroupSettings })[]> {
    return this.db.asPrivileged(() =>
      this.many(
        `SELECT ${CLINIC}, o.settings AS "group" FROM tenants t JOIN organisations o ON o.id = t.org_id
         WHERE t.status = 'active' ORDER BY t.name LIMIT 200`,
      ),
    );
  }

  current(): Promise<Clinic> {
    return this.required<Clinic>('Clinic', `SELECT ${CLINIC} FROM tenants t WHERE t.id = $1`, [
      this.db.tenantId,
    ]);
  }

  updateClinic(
    id: string,
    patch: Partial<Pick<Clinic, 'name' | 'timezone' | 'phone' | 'address' | 'branding'>>,
  ) {
    return this.required<Clinic>(
      'Clinic',
      `UPDATE tenants t SET name = COALESCE($2, name), timezone = COALESCE($3, timezone),
         phone = CASE WHEN $4 THEN $5 ELSE phone END, address = CASE WHEN $6 THEN $7 ELSE address END,
         branding = COALESCE($8::jsonb, branding)
       WHERE id = $1 RETURNING ${CLINIC}`,
      [
        id,
        patch.name ?? null,
        patch.timezone ?? null,
        patch.phone !== undefined,
        patch.phone ?? null,
        patch.address !== undefined,
        patch.address ?? null,
        patch.branding ? JSON.stringify(patch.branding) : null,
      ],
    );
  }

  async saveTenantConfig(config: Partial<ClinicSettings>): Promise<void> {
    await this.db.query('UPDATE tenants SET tenant_config = $2 WHERE id = $1', [
      this.db.tenantId,
      JSON.stringify(config),
    ]);
  }

  settings() {
    return this.required<{ group: GroupSettings; tenant: Partial<ClinicSettings> }>(
      'Clinic',
      `SELECT o.settings AS "group", t.tenant_config AS tenant
       FROM tenants t JOIN organisations o ON o.id = t.org_id WHERE t.id = $1`,
      [this.db.tenantId],
    );
  }

  privilegedOrganisation(id: string): Promise<Organisation> {
    return this.db.asPrivileged(() =>
      this.required<Organisation>(
        'Organisation',
        'SELECT id, name, subscription_tier, settings FROM organisations WHERE id = $1',
        [id],
      ),
    );
  }

  privilegedSaveGroupSettings(orgId: string, settings: GroupSettings): Promise<Organisation> {
    return this.db.asPrivileged(() =>
      this.required<Organisation>(
        'Organisation',
        'UPDATE organisations SET settings = $2 WHERE id = $1 RETURNING id, name, subscription_tier, settings',
        [orgId, JSON.stringify(settings)],
      ),
    );
  }

  privilegedCreateClinic(
    orgId: string,
    c: {
      name: string;
      slug: string;
      timezone: string;
      phone: string | null;
      address: string | null;
      branding: object;
    },
  ) {
    return this.db.asPrivileged(() =>
      this.first<Clinic>(
        `INSERT INTO tenants AS t (org_id, name, slug, timezone, phone, address, branding)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${CLINIC}`,
        [orgId, c.name, c.slug, c.timezone, c.phone, c.address, JSON.stringify(c.branding)],
      ),
    );
  }

  privilegedSetStatus(
    id: string,
    orgId: string | null,
    status: 'active' | 'suspended',
  ): Promise<Clinic> {
    return this.db.asPrivileged(() =>
      this.required<Clinic>(
        'Clinic',
        `UPDATE tenants t SET status = $3 WHERE id = $1 AND ($2::uuid IS NULL OR org_id = $2) RETURNING ${CLINIC}`,
        [id, orgId, status],
      ),
    );
  }

  privilegedOrganisations(): Promise<OrganisationSummary[]> {
    return this.db.asPrivileged(() =>
      this.many(
        `SELECT o.id, o.name, o.subscription_tier, count(t.id) AS clinic_count
         FROM organisations o LEFT JOIN tenants t ON t.org_id = o.id GROUP BY o.id ORDER BY o.name`,
      ),
    );
  }

  privilegedCreateOrganisation(name: string, tier: string): Promise<OrganisationSummary> {
    return this.db.asPrivileged(() =>
      this.first(
        `INSERT INTO organisations (name, subscription_tier) VALUES ($1, $2)
         RETURNING id, name, subscription_tier, 0 AS clinic_count`,
        [name, tier],
      ),
    );
  }
}
