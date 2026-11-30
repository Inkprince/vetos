import { Inject, Injectable } from '@nestjs/common';
import { type AuthClaims, type AuthUser, isGroupRole } from '@vetos/auth';
import type { AuthenticatedRequest } from '@vetos/auth/nest';
import { resolveSettings } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import { CIPHER } from '../../common/tokens';
import { TenancyRepository, type UserRow } from './tenancy.repository';

type Outcome = { user: AuthUser } | { error: NonNullable<AuthenticatedRequest['authError']> };

const CACHE_MS = 15_000;

/** Turns verified claims into a VetOS user. The database has the final word on role and status. */
@Injectable()
export class IdentityService {
  private readonly cache = new Map<string, { at: number; row: UserRow }>();

  constructor(
    @Inject(TenancyRepository) private readonly repository: TenancyRepository,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
  ) {}

  async resolve(claims: AuthClaims, device: string, clinicHeader: string | null): Promise<Outcome> {
    const key = `${claims.sub}|${claims.sessionKey}`;
    const hit = this.cache.get(key);
    let row = hit && Date.now() - hit.at < CACHE_MS ? hit.row : null;
    if (!row) {
      const found = await this.load(claims);
      if (
        !found ||
        !found.active ||
        found.role !== claims.role ||
        found.tenantStatus === 'suspended'
      ) {
        return { error: 'invalid' };
      }
      if (!isGroupRole(claims.role) && found.tenantId !== claims.tenantId)
        return { error: 'invalid' };
      const session = await this.repository.privilegedTouchSession(
        found.id,
        claims.sessionKey,
        device.slice(0, 200),
      );
      if (session.revoked) return { error: 'revoked' };
      if (session.isNew) await this.enforceSingleSession(found, claims.sessionKey);
      if (this.cache.size > 5_000) this.cache.clear();
      this.cache.set(key, { at: Date.now(), row: found });
      row = found;
    }
    const user: AuthUser = {
      ...claims,
      userId: row.id,
      orgId: row.orgId ?? claims.orgId,
      name: row.fullName,
      activeTenantId: claims.tenantId,
    };
    if (!clinicHeader || clinicHeader === claims.tenantId) return { user };
    if (claims.role === 'pet_owner') return { error: 'forbidden_clinic' };
    const allowed = await this.repository.privilegedAccessibleClinics({
      userId: row.id,
      role: row.role,
      orgId: row.orgId,
    });
    return allowed.some((c) => c.id === clinicHeader)
      ? { user: { ...user, activeTenantId: clinicHeader } }
      : { error: 'forbidden_clinic' };
  }

  forget(subject?: string): void {
    if (!subject) this.cache.clear();
    else
      for (const key of this.cache.keys())
        if (key.startsWith(`${subject}|`)) this.cache.delete(key);
  }

  private async load(claims: AuthClaims): Promise<UserRow | null> {
    const known = await this.repository.privilegedUserBySubject(claims.sub);
    if (known || !claims.email) return known;
    const emailHash = this.cipher.blindIndex(claims.email);
    const invited = await this.repository.privilegedClaimInvite(claims, emailHash);
    if (invited || claims.role !== 'pet_owner' || !claims.tenantId) return invited;
    return this.repository.createPetOwner({
      tenantId: claims.tenantId,
      subject: claims.sub,
      name: claims.name ?? 'New client',
      emailEnc: this.cipher.encrypt(claims.email),
      emailHash,
    });
  }

  private async enforceSingleSession(row: UserRow, sessionKey: string): Promise<void> {
    if (!row.tenantId) return;
    const settings = await this.repository.privilegedSettings(row.tenantId);
    if (settings && resolveSettings(settings.group, settings.tenant).singleSession) {
      await this.repository.privilegedRevokeOthers(row.id, sessionKey);
      this.cache.clear();
    }
  }
}
