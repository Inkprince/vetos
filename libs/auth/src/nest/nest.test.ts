import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { SignJWT, UnsecuredJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../roles';
import type { AuthUser } from '../claims';
import {
  AuthorisationGuard,
  CrossTenant,
  Public,
  RequirePermissions,
  Roles,
  TokenVerifier,
  type AuthenticatedRequest,
} from './index';

class Handlers {
  @Public() open() {}
  @Roles('vet') vetOnly() {}
  @RequirePermissions('billing:read') billing() {}
  @RequirePermissions('reports:group') @CrossTenant() group() {}
  undecorated() {}
}

const user = (role: AuthUser['role'], activeTenantId: string | null = 't1'): AuthUser => ({
  sub: 's',
  userId: 'u',
  sessionKey: 'k',
  role,
  orgId: 'o',
  tenantId: activeTenantId,
  activeTenantId,
  permissions: [...ROLE_PERMISSIONS[role]],
  email: null,
  name: null,
  expiresAt: 0,
});

const context = (
  handler: keyof Handlers,
  request: Partial<AuthenticatedRequest>,
): ExecutionContext =>
  ({
    getType: () => 'http',
    getHandler: () => Handlers.prototype[handler],
    getClass: () => Handlers,
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe('AuthorisationGuard', () => {
  const guard = new AuthorisationGuard(new Reflector());
  const run = (h: keyof Handlers, u?: AuthUser, authError?: AuthenticatedRequest['authError']) => {
    try {
      return guard.canActivate(context(h, { user: u, authError }));
    } catch (e) {
      return (e as { code: string }).code;
    }
  };

  it('allows public handlers anonymously', () => expect(run('open')).toBe(true));
  it('requires a user', () => expect(run('vetOnly')).toBe('UNAUTHENTICATED'));
  it('denies undecorated handlers to everyone', () =>
    expect(run('undecorated', user('super_admin'))).toBe('FORBIDDEN'));
  it('checks roles', () => {
    expect(run('vetOnly', user('vet'))).toBe(true);
    expect(run('vetOnly', user('nurse'))).toBe('FORBIDDEN');
  });
  it('checks permissions', () => {
    expect(run('billing', user('receptionist'))).toBe(true);
    expect(run('billing', user('vet'))).toBe('FORBIDDEN');
  });
  it('requires an active clinic unless the handler is cross-tenant', () => {
    expect(run('billing', user('group_admin', null))).toBe('FORBIDDEN');
    expect(run('group', user('group_admin', null))).toBe(true);
  });
  it('reports a clinic the user may not enter', () =>
    expect(run('billing', undefined, 'forbidden_clinic')).toBe('FORBIDDEN'));
});

describe('TokenVerifier', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const server = setupServer(
    http.get('https://idp.test/.well-known/openid-configuration', () =>
      HttpResponse.json({ jwks_uri: 'https://idp.test/jwks' }),
    ),
    http.get('https://idp.test/jwks', () => HttpResponse.json({ keys: [jwk] })),
  );
  beforeAll(() => server.listen());
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  const sign = (over: { exp?: string; aud?: string; iss?: string; role?: string } = {}) =>
    new SignJWT({ role: over.role ?? 'vet', tenant_id: 't1', org_id: 'o1' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject('s')
      .setIssuer(over.iss ?? 'https://idp.test')
      .setAudience(over.aud ?? 'api')
      .setExpirationTime(over.exp ?? '5m')
      .sign(privateKey);
  const options = { issuer: 'https://idp.test', audience: 'api', namespace: '' };
  const local = new TokenVerifier({ ...options, keys: createLocalJWKSet({ keys: [jwk] }) });

  it('accepts a good token through discovery', async () => {
    const verifier = new TokenVerifier(options);
    expect(await verifier.verify(await sign())).toMatchObject({
      ok: true,
      claims: { role: 'vet' },
    });
  });

  it('distinguishes expiry from tampering', async () => {
    expect(await local.verify(await sign({ exp: '-1m' }))).toEqual({
      ok: false,
      reason: 'expired',
    });
    const [h, p, s] = (await sign()).split('.');
    const forged = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(p!, 'base64url').toString()),
        role: 'super_admin',
      }),
    ).toString('base64url');
    expect(await local.verify(`${h}.${forged}.${s}`)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects wrong audience, issuer, role and alg=none', async () => {
    const none = new UnsecuredJWT({ role: 'super_admin' })
      .setSubject('s')
      .setIssuer('https://idp.test')
      .setAudience('api')
      .setExpirationTime('5m')
      .encode();
    for (const token of [
      await sign({ aud: 'other' }),
      await sign({ iss: 'https://evil.test' }),
      await sign({ role: 'root' }),
      none,
      'junk',
    ]) {
      expect(await local.verify(token)).toEqual({ ok: false, reason: 'invalid' });
    }
  });

  it('treats an unreachable IdP as invalid, then recovers', async () => {
    const verifier = new TokenVerifier(options);
    server.use(
      http.get(
        'https://idp.test/.well-known/openid-configuration',
        () => new HttpResponse(null, { status: 500 }),
        { once: true },
      ),
    );
    expect(await verifier.verify(await sign())).toEqual({ ok: false, reason: 'invalid' });
    expect(await verifier.verify(await sign())).toMatchObject({ ok: true });
  });
});
