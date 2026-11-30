import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createIdp } from './server.mjs';

const NS = 'https://vetos.app/';
let server;
let base;
beforeAll(async () => {
  server = await createIdp({
    issuer: 'http://idp.test',
    audience: 'api',
    namespace: NS,
    redirectHosts: ['http://app.test'],
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const post = (path, fields) =>
  fetch(base + path, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' });
const authorize = (over = {}) =>
  post('/authorize', {
    sub: 'dev|james',
    redirect_uri: 'http://app.test/cb',
    state: 's',
    nonce: 'n',
    client_id: 'web',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...over,
  });
const codeFrom = (r) => new URL(r.headers.get('location')).searchParams.get('code');
const exchange = (code, v = verifier) =>
  post('/token', {
    grant_type: 'authorization_code',
    code,
    code_verifier: v,
    redirect_uri: 'http://app.test/cb',
  });
const refresh = (t) => post('/token', { grant_type: 'refresh_token', refresh_token: t });

describe('development IdP', () => {
  it('issues a verifiable token with VetOS claims', async () => {
    const tokens = await (await exchange(codeFrom(await authorize()))).json();
    const { payload } = await jwtVerify(
      tokens.access_token,
      createRemoteJWKSet(new URL(`${base}/jwks`)),
      {
        issuer: 'http://idp.test',
        audience: 'api',
      },
    );
    expect(payload).toMatchObject({ sub: 'dev|james', [`${NS}role`]: 'vet' });
    expect(tokens.expires_in).toBe(900);
  });

  it('enforces PKCE, single-use codes and redirect allowlists', async () => {
    const code = codeFrom(await authorize());
    expect((await exchange(code, 'wrong')).status).toBe(400);
    expect((await exchange(code)).status).toBe(400);
    expect((await authorize({ redirect_uri: 'http://evil.test/cb' })).status).toBe(400);
    expect((await authorize({ code_challenge_method: 'plain' })).status).toBe(400);
    expect((await authorize({ sub: 'dev|nobody' })).status).toBe(400);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const first = await (await exchange(codeFrom(await authorize()))).json();
    const second = await (await refresh(first.refresh_token)).json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
    expect((await refresh(first.refresh_token)).status).toBe(400);
    expect((await refresh(second.refresh_token)).status).toBe(400);
    vi.useRealTimers();
  });

  it('signs up a pet owner for the hinted clinic only', async () => {
    const r = await authorize({
      sub: '',
      new_name: 'New',
      new_email: 'n@x.io',
      tenant_hint: 'bondi-harbour',
    });
    expect(r.status).toBe(302);
    expect((await authorize({ sub: '', new_email: 'n@x.io', tenant_hint: 'nope' })).status).toBe(
      400,
    );
  });

  it('escapes query values on the sign-in page', async () => {
    const q = new URLSearchParams({
      redirect_uri: 'http://app.test/cb',
      state: '"><script>x</script>',
      tenant_hint: 'bondi-harbour',
    });
    const html = await (await fetch(`${base}/authorize?${q}`)).text();
    expect(html).not.toContain('<script>x');
    expect(html).toContain('New pet owner');
  });

  it('serves discovery and logout', async () => {
    expect((await (await fetch(`${base}/.well-known/openid-configuration`)).json()).issuer).toBe(
      'http://idp.test',
    );
    const out = await fetch(`${base}/logout?post_logout_redirect_uri=http://app.test`, {
      redirect: 'manual',
    });
    expect(out.headers.get('location')).toBe('http://app.test');
    expect((await fetch(`${base}/logout?post_logout_redirect_uri=http://evil.test`)).status).toBe(
      200,
    );
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });
});
