import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  decodeJwt,
  effectivePermissions,
  isGroupRole,
  isStaffRole,
  parseClaims,
} from './index';

const NS = 'https://vetos.app/';
const claims = (extra: Record<string, unknown> = {}) => ({
  sub: 'dev|1',
  exp: 2_000_000_000,
  [`${NS}role`]: 'vet',
  [`${NS}tenant_id`]: 't1',
  [`${NS}org_id`]: 'o1',
  ...extra,
});

describe('role permissions', () => {
  it('limits clinical writes to clinicians', () => {
    const writers = ROLES.filter((r) => ROLE_PERMISSIONS[r].includes('records:write'));
    expect(writers).toEqual(['vet']);
    expect(ROLE_PERMISSIONS.receptionist).not.toContain('records:read');
    expect(ROLE_PERMISSIONS.pet_owner).toEqual(['notifications:read', 'portal:access']);
  });

  it('is hierarchical for administrators', () => {
    for (const p of ROLE_PERMISSIONS.clinic_admin)
      expect(ROLE_PERMISSIONS.group_admin).toContain(p);
    for (const p of ROLE_PERMISSIONS.group_admin) expect(ROLE_PERMISSIONS.super_admin).toContain(p);
  });

  it('grants only known permissions', () => {
    for (const role of ROLES)
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toContain(p);
  });

  it('lets a token narrow but never widen', () => {
    expect(effectivePermissions('pet_owner', ['platform:manage', 'portal:access'])).toEqual([
      'portal:access',
    ]);
    expect(effectivePermissions('vet', [])).toEqual([...ROLE_PERMISSIONS.vet]);
    expect([isGroupRole('group_admin'), isStaffRole('pet_owner')]).toEqual([true, false]);
  });
});

describe('parseClaims', () => {
  it('reads namespaced and bare claims', () => {
    expect(parseClaims(claims(), NS)).toMatchObject({
      role: 'vet',
      tenantId: 't1',
      sessionKey: 'dev|1',
    });
    expect(
      parseClaims(
        { sub: 's', exp: 1, role: 'group_admin', org_id: 'o', sid: 'x', tenant_id: 'ignored' },
        NS,
      ),
    ).toMatchObject({ role: 'group_admin', tenantId: null, sessionKey: 'x' });
  });

  it.each([
    ['unknown role', { [`${NS}role`]: 'root' }],
    ['no subject', { sub: undefined }],
    ['no expiry', { exp: undefined }],
    ['staff without a clinic', { [`${NS}tenant_id`]: undefined }],
    [
      'group admin without an organisation',
      { [`${NS}role`]: 'group_admin', [`${NS}org_id`]: undefined },
    ],
  ])('rejects %s', (_, patch) => expect(parseClaims(claims(patch), NS)).toBeNull());
});

describe('decodeJwt', () => {
  it('reads payloads and tolerates garbage', () => {
    const token = `h.${Buffer.from('{"a":1}').toString('base64url')}.s`;
    expect(decodeJwt(token)).toEqual({ a: 1 });
    expect([decodeJwt('x'), decodeJwt('a.b.c'), decodeJwt('a.MQ.c')]).toEqual([null, null, null]);
  });
});
