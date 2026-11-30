import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  RateLimiter,
  type WebAuthConfig,
  cookieNames,
  createAuthProxy,
  createCsrfToken,
  handleCallback,
  handleGraphQL,
  handleLogin,
  handleLogout,
  handleSelectClinic,
  loadWebAuthConfig,
  pkceChallenge,
  readSession,
  rolesFor,
  safeReturnTo,
  serverHeaders,
  verifyCsrf,
} from './index';

const c: WebAuthConfig = {
  issuer: 'https://idp.test',
  clientId: 'web',
  clientSecret: 'shh',
  audience: 'api',
  namespace: '',
  baseUrl: 'https://app.test',
  apiUrl: 'https://api.test',
  sessionSecret: 'x'.repeat(32),
  secure: true,
  cookiePrefix: '__Host-vetos_web_',
};
const names = cookieNames(c);
const jwt = (payload: object) =>
  `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
const access = (over: object = {}) =>
  jwt({
    sub: 's',
    exp: Math.floor(Date.now() / 1000) + 900,
    role: 'vet',
    tenant_id: 't',
    org_id: 'o',
    ...over,
  });

let tokenCalls: URLSearchParams[] = [];
let apiCalls: Headers[] = [];
let nonce = '';
const server = setupServer(
  http.get('https://idp.test/.well-known/openid-configuration', () =>
    HttpResponse.json({
      authorization_endpoint: 'https://idp.test/authorize',
      token_endpoint: 'https://idp.test/token',
      end_session_endpoint: 'https://idp.test/logout',
    }),
  ),
  http.post('https://idp.test/token', async ({ request }) => {
    tokenCalls.push(new URLSearchParams(await request.text()));
    return HttpResponse.json({
      access_token: access(),
      refresh_token: 'rt2',
      id_token: jwt({ nonce }),
      expires_in: 900,
    });
  }),
  http.post('https://api.test/graphql', ({ request }) => {
    apiCalls.push(request.headers);
    return HttpResponse.json({ data: { ok: true } });
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  tokenCalls = [];
  apiCalls = [];
});
afterAll(() => server.close());

const req = (
  path: string,
  init: {
    method?: string;
    cookies?: Record<string, string>;
    headers?: Record<string, string>;
    body?: BodyInit;
  } = {},
) =>
  new NextRequest(`https://app.test${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: init.body } : {}),
    headers: {
      ...init.headers,
      ...(init.cookies
        ? {
            cookie: Object.entries(init.cookies)
              .map(([k, v]) => `${k}=${v}`)
              .join('; '),
          }
        : {}),
    },
  });

describe('helpers', () => {
  it.each([
    ['/patients?x=1', '/patients?x=1'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    ['/api/auth/logout', '/'],
    ['/a\nb', '/'],
    [null, '/'],
  ])('safeReturnTo(%s)', (input, out) => expect(safeReturnTo(input)).toBe(out));

  it('matches the RFC 7636 challenge vector', () =>
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    ));

  it('verifies csrf pairs', () => {
    const t = createCsrfToken('secret');
    expect(verifyCsrf('secret', t, t)).toBe(true);
    expect(verifyCsrf('other', t, t)).toBe(false);
    expect(verifyCsrf('secret', t, null)).toBe(false);
    expect(verifyCsrf('secret', 'a.b', 'a.b')).toBe(false);
    expect(verifyCsrf('secret', 'a', 'a')).toBe(false);
  });

  it('limits within a window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 100, () => now);
    expect([
      limiter.allow('a'),
      limiter.allow('a'),
      limiter.allow('a'),
      limiter.allow('b'),
    ]).toEqual([true, true, false, true]);
    now = 100;
    expect(limiter.allow('a')).toBe(true);
  });

  it('loads configuration and insists on required values', () => {
    const env = {
      WEB_URL: 'http://localhost:3000/',
      OIDC_ISSUER: 'https://i/',
      OIDC_CLIENT_ID: 'x',
      OIDC_AUDIENCE: 'a',
      API_URL: 'http://api/',
      SESSION_SECRET: 's',
    } as unknown as NodeJS.ProcessEnv;
    expect(loadWebAuthConfig('web', env)).toMatchObject({
      secure: false,
      cookiePrefix: 'vetos_web_',
      issuer: 'https://i',
    });
    expect(() => loadWebAuthConfig('portal', env)).toThrow('PORTAL_URL');
  });

  it('reads the session from cookies', () => {
    const jar = (v: Record<string, string>) => ({
      get: (n: string) => (v[n] ? { value: v[n] } : undefined),
    });
    const s = readSession(jar({ [names.access]: access(), [names.clinic]: 'c1' }), c);
    expect(s?.claims.role).toBe('vet');
    expect(serverHeaders(s)).toMatchObject({ 'x-vetos-clinic-id': 'c1' });
    expect(readSession(jar({}), c)).toBeNull();
    expect(serverHeaders(null)).toEqual({});
  });
});

describe('sign-in flow', () => {
  it('completes PKCE and sets Strict, HttpOnly, Secure cookies', async () => {
    const login = await handleLogin(
      req('/api/auth/login?returnTo=/patients&clinic=bondi&signup=1'),
      c,
    );
    const url = new URL(login.headers.get('location')!);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('tenant_hint')).toBe('bondi');
    expect(url.searchParams.get('screen_hint')).toBe('signup');
    nonce = url.searchParams.get('nonce')!;
    const flow = login.cookies.get(names.flow)!;
    expect(flow).toMatchObject({ sameSite: 'lax', httpOnly: true, secure: true });

    const done = await handleCallback(
      req(`/api/auth/callback?code=abc&state=${url.searchParams.get('state')}`, {
        cookies: { [names.flow]: flow.value },
      }),
      c,
    );
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('url=/patients');
    expect(done.cookies.get(names.access)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
    });
    expect(done.cookies.get(names.refresh)?.value).toBe('rt2');
    const verifier = tokenCalls[0]!.get('code_verifier')!;
    expect(pkceChallenge(verifier)).toBe(url.searchParams.get('code_challenge'));
  });

  const flowCookie = (over: object = {}) => ({
    [names.flow]: Buffer.from(
      JSON.stringify({ state: 's', nonce: 'n', verifier: 'v', returnTo: '/', ...over }),
    ).toString('base64url'),
  });
  const errorOf = (r: Response) => new URL(r.headers.get('location')!).searchParams.get('error');

  it('rejects a mismatched state, missing flow and corrupt flow', async () => {
    expect(
      errorOf(
        await handleCallback(
          req('/api/auth/callback?code=a&state=zzz', { cookies: flowCookie() }),
          c,
        ),
      ),
    ).toBe('state');
    expect(errorOf(await handleCallback(req('/api/auth/callback?code=a&state=s'), c))).toBe(
      'state',
    );
    expect(
      errorOf(
        await handleCallback(
          req('/api/auth/callback?code=a&state=s', { cookies: { [names.flow]: '%%%' } }),
          c,
        ),
      ),
    ).toBe('state');
  });

  it('rejects a replayed id token and a failed exchange', async () => {
    nonce = 'different';
    expect(
      errorOf(
        await handleCallback(
          req('/api/auth/callback?code=a&state=s', { cookies: flowCookie() }),
          c,
        ),
      ),
    ).toBe('nonce');
    server.use(http.post('https://idp.test/token', () => new HttpResponse(null, { status: 400 })));
    expect(
      errorOf(
        await handleCallback(
          req('/api/auth/callback?code=a&state=s', { cookies: flowCookie() }),
          c,
        ),
      ),
    ).toBe('exchange');
  });

  it('rejects an account with no VetOS access', async () => {
    server.use(
      http.post('https://idp.test/token', () =>
        HttpResponse.json({ access_token: jwt({ sub: 'x' }), id_token: jwt({ nonce: 'n' }) }),
      ),
    );
    expect(
      errorOf(
        await handleCallback(
          req('/api/auth/callback?code=a&state=s', { cookies: flowCookie() }),
          c,
        ),
      ),
    ).toBe('access');
  });

  it('rate limits sign-in attempts per address', async () => {
    const attempt = () =>
      handleLogin(req('/api/auth/login', { headers: { 'x-forwarded-for': '9.9.9.9' } }), c);
    for (let i = 0; i < 20; i += 1) expect((await attempt()).status).toBe(307);
    expect((await attempt()).status).toBe(429);
  });

  it('logs out only with a csrf token', async () => {
    expect((await handleLogout(req('/api/auth/logout', { method: 'POST' }), c)).status).toBe(403);
    const t = createCsrfToken(c.sessionSecret);
    const out = await handleLogout(
      req('/api/auth/logout', {
        method: 'POST',
        cookies: { [names.csrf]: t, [names.idToken]: 'idt' },
        headers: { 'x-csrf-token': t },
      }),
      c,
    );
    expect(out.status).toBe(303);
    expect(out.headers.get('location')).toContain('id_token_hint=idt');
    expect(out.cookies.get(names.access)?.value).toBe('');
  });
});

describe('graphql endpoint', () => {
  const t = createCsrfToken(c.sessionSecret);
  const call = (
    over: {
      cookies?: Record<string, string>;
      headers?: Record<string, string>;
      body?: string;
    } = {},
  ) =>
    handleGraphQL(
      req('/api/graphql', {
        method: 'POST',
        body: over.body ?? '{"query":"{ok}"}',
        cookies: { [names.csrf]: t, ...over.cookies },
        headers: { 'x-csrf-token': t, ...over.headers },
      }),
      c,
    );

  it('forwards the bearer token and clinic', async () => {
    const r = await call({
      cookies: { [names.access]: 'tok', [names.clinic]: 'c1' },
      headers: { origin: 'https://app.test' },
    });
    expect(await r.json()).toEqual({ data: { ok: true } });
    expect(apiCalls[0]!.get('authorization')).toBe('Bearer tok');
    expect(apiCalls[0]!.get('x-vetos-clinic-id')).toBe('c1');
  });

  it('blocks missing csrf, foreign origins and huge bodies', async () => {
    expect((await call({ headers: { 'x-csrf-token': 'no' } })).status).toBe(403);
    expect((await call({ headers: { origin: 'https://evil.test' } })).status).toBe(403);
    expect((await call({ body: 'x'.repeat(1_000_001) })).status).toBe(413);
    expect(apiCalls).toHaveLength(0);
  });

  it('answers 503 when the API is down', async () => {
    server.use(http.post('https://api.test/graphql', () => HttpResponse.error()));
    expect((await call()).status).toBe(503);
  });
});

describe('clinic selection', () => {
  const t = createCsrfToken(c.sessionSecret);
  const select = (body: string, header = t) =>
    handleSelectClinic(
      req('/api/auth/clinic', {
        method: 'POST',
        body,
        cookies: { [names.csrf]: t },
        headers: { 'x-csrf-token': header },
      }),
      c,
    );
  const id = '20000000-0000-4000-8000-000000000001';

  it('stores, clears and validates', async () => {
    expect((await select(JSON.stringify({ clinicId: id }))).cookies.get(names.clinic)?.value).toBe(
      id,
    );
    expect((await select('{}')).cookies.get(names.clinic)?.value).toBe('');
    expect((await select('{"clinicId":"drop table"}')).status).toBe(400);
    expect((await select('not json', 'bad')).status).toBe(403);
  });
});

describe('proxy', () => {
  const proxy = createAuthProxy({
    config: () => c,
    isPublic: (p) => p === '/login' || p.startsWith('/api/auth/'),
    routeRoles: { '/settings': ['clinic_admin'], '/settings/me': ['vet'] },
    defaultRoles: ['vet', 'clinic_admin'],
    csp: () => ({ connect: ['https://files.test'] }),
  });

  it('prefers the most specific route', () => {
    const o = {
      routeRoles: { '/a': ['vet' as const], '/a/b': ['nurse' as const] },
      defaultRoles: [],
    };
    expect([rolesFor('/a/b/c', o), rolesFor('/a', o), rolesFor('/ab', o)]).toEqual([
      ['nurse'],
      ['vet'],
      [],
    ]);
  });

  it('redirects anonymous pages and 401s anonymous API calls', async () => {
    const page = await proxy(req('/patients?q=1'));
    expect(page.headers.get('location')).toBe(
      'https://app.test/login?returnTo=%2Fpatients%3Fq%3D1',
    );
    expect((await proxy(req('/api/graphql', { method: 'POST' }))).status).toBe(401);
    expect((await proxy(req('/login'))).status).toBe(200);
  });

  it('sets security headers with a fresh nonce and issues a csrf cookie', async () => {
    const [a, b] = [await proxy(req('/login')), await proxy(req('/login'))];
    const csp = a.headers.get('content-security-policy')!;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://files.test');
    expect(csp).not.toBe(b.headers.get('content-security-policy'));
    expect(a.headers.get('strict-transport-security')).toContain('max-age');
    expect(a.cookies.get(names.csrf)).toMatchObject({ sameSite: 'strict', secure: true });
  });

  it('enforces roles per route', async () => {
    const cookies = { [names.access]: access() };
    expect((await proxy(req('/settings', { cookies }))).status).toBe(403);
    expect((await proxy(req('/settings/me', { cookies }))).status).toBe(200);
    expect((await proxy(req('/', { cookies }))).status).toBe(200);
  });

  it('refreshes once for parallel requests and hands pages the new token', async () => {
    const cookies = { [names.access]: access({ exp: 1 }), [names.refresh]: 'rt-parallel' };
    const results = await Promise.all([1, 2, 3].map(() => proxy(req('/', { cookies }))));
    expect(tokenCalls).toHaveLength(1);
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.cookies.get(names.refresh)?.value).toBe('rt2');
      expect(r.headers.get('x-middleware-request-cookie')).toContain(`${names.access}=h.`);
    }
  });

  it('signs out when the refresh token is rejected', async () => {
    server.use(http.post('https://idp.test/token', () => new HttpResponse(null, { status: 400 })));
    const r = await proxy(req('/', { cookies: { [names.refresh]: 'rt-bad' } }));
    expect(r.headers.get('location')).toContain('/login');
    expect(r.cookies.get(names.refresh)?.value).toBe('');
  });

  it('treats an expired token without a refresh token as signed out', async () => {
    const r = await proxy(req('/', { cookies: { [names.access]: access({ exp: 1 }) } }));
    expect(r.headers.get('location')).toContain('/login');
  });
});
