import { type Permission, type Role, effectivePermissions, isGroupRole, isRole } from './roles';

export interface AuthClaims {
  sub: string;
  sessionKey: string;
  role: Role;
  orgId: string | null;
  tenantId: string | null;
  permissions: Permission[];
  email: string | null;
  name: string | null;
  expiresAt: number;
}

export interface AuthUser extends AuthClaims {
  userId: string;
  /** Clinic this request acts on. Null until a group role chooses one. */
  activeTenantId: string | null;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Returns null unless every claim authorisation depends on is present and coherent. */
export function parseClaims(
  payload: Record<string, unknown>,
  namespace: string,
): AuthClaims | null {
  const get = (key: string) => payload[`${namespace}${key}`] ?? payload[key];
  const role = get('role');
  const sub = text(payload['sub']);
  const exp = payload['exp'];
  if (!sub || !isRole(role) || typeof exp !== 'number') return null;

  const tenantId = text(get('tenant_id'));
  const orgId = text(get('org_id'));
  if (!isGroupRole(role) && !tenantId) return null;
  if (role === 'group_admin' && !orgId) return null;

  const claimed = get('permissions');
  return {
    sub,
    sessionKey: text(get('sid')) ?? sub,
    role,
    orgId,
    tenantId: isGroupRole(role) ? null : tenantId,
    permissions: effectivePermissions(
      role,
      Array.isArray(claimed) ? claimed.filter((p) => typeof p === 'string') : null,
    ),
    email: text(get('email')),
    name: text(get('name')),
    expiresAt: exp,
  };
}

/** Reads a JWT without verifying it. Fine for UI routing; the API verifies every signature itself. */
export function decodeJwt(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
