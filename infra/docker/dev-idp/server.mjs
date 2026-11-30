/**
 * Development identity provider: OIDC discovery, authorization code + PKCE, refresh token rotation
 * with reuse detection, RS256 access tokens carrying the VetOS claims, and logout.
 *
 * It signs people in by choosing a name from a list. It refuses to start in production.
 */
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

const ORG = '10000000-0000-4000-8000-000000000001';
const BONDI = '20000000-0000-4000-8000-000000000001';
const FREO = '20000000-0000-4000-8000-000000000002';

const person = (id, name, role, tenantId, orgId = ORG) => ({
  sub: `dev|${id}`,
  name,
  email: `${id}@vetos.local`,
  role,
  tenantId,
  orgId,
});

/** Mirrors libs/db/seed/0001_organisation.sql. */
export const PEOPLE = [
  person('super', 'Priya Platform', 'super_admin', null, null),
  person('michelle', 'Michelle Okafor', 'group_admin', null),
  person('sarah', 'Sarah Lindqvist', 'clinic_admin', BONDI),
  person('james', 'Dr James Whitlock', 'vet', BONDI),
  person('amara', 'Dr Amara Nwosu', 'vet', BONDI),
  person('noah', 'Noah Tran', 'nurse', BONDI),
  person('grace', 'Grace Pham', 'receptionist', BONDI),
  person('david', 'David Marsh', 'pet_owner', BONDI),
  person('elena', 'Elena Rossi', 'pet_owner', BONDI),
  person('tom', 'Tom Becker', 'pet_owner', BONDI),
  person('olivia', 'Olivia Grant', 'clinic_admin', FREO),
  person('raj', 'Dr Raj Menon', 'vet', FREO),
  person('hannah', 'Dr Hannah Cole', 'vet', FREO),
  person('lucas', 'Lucas Ferri', 'nurse', FREO),
  person('mia', 'Mia Duarte', 'receptionist', FREO),
  person('zoe', 'Zoe Hart', 'pet_owner', FREO),
  person('ben', 'Ben Adeyemi', 'pet_owner', FREO),
];

const CLINICS = { 'bondi-harbour': BONDI, 'fremantle-paws': FREO };
const TENANT_NAMES = { [BONDI]: 'Bondi Harbour Vets', [FREO]: 'Fremantle Paws' };
const REFRESH_LEEWAY_MS = 10_000;
const ACCESS_TTL = 15 * 60;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const token = () => randomBytes(32).toString('base64url');

export async function createIdp({ issuer, audience, namespace, redirectHosts }) {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'dev', alg: 'RS256', use: 'sig' };
  const people = new Map(PEOPLE.map((p) => [p.sub, p]));
  const codes = new Map();
  const refreshTokens = new Map();

  const allowedRedirect = (uri) => {
    try {
      return redirectHosts.includes(new URL(uri).origin);
    } catch {
      return false;
    }
  };

  const sign = (claims, p, aud) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'dev' })
      .setSubject(p.sub)
      .setIssuer(issuer)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL}s`)
      .sign(privateKey);

  async function issue(grant) {
    const p = people.get(grant.sub);
    const custom = {
      [`${namespace}role`]: p.role,
      [`${namespace}tenant_id`]: p.tenantId,
      [`${namespace}org_id`]: p.orgId,
      [`${namespace}sid`]: grant.sid,
      [`${namespace}email`]: p.email,
      [`${namespace}name`]: p.name,
      [`${namespace}permissions`]: [],
    };
    const refresh = token();
    refreshTokens.set(refresh, { ...grant, usedAt: null, expires: Date.now() + REFRESH_TTL_MS });
    return {
      access_token: await sign(custom, p, audience),
      id_token: await sign({ name: p.name, email: p.email, nonce: grant.nonce }, p, grant.clientId),
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL,
      scope: 'openid profile email offline_access',
    };
  }

  /** Reuse outside the leeway means a stolen token: the whole family is revoked. */
  function redeemRefresh(value) {
    const grant = refreshTokens.get(value);
    if (!grant || grant.expires < Date.now()) return null;
    if (grant.usedAt && Date.now() - grant.usedAt > REFRESH_LEEWAY_MS) {
      for (const [k, v] of refreshTokens) if (v.family === grant.family) refreshTokens.delete(k);
      return null;
    }
    grant.usedAt ??= Date.now();
    return grant;
  }

  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#17211f}
h1{font-size:1.4rem}h2{font-size:1rem;margin:1.5rem 0 .5rem}
button,input{font:inherit;padding:.6rem .8rem;border:1px solid #7d8b88;border-radius:8px;background:#fff;width:100%;text-align:left;margin:.2rem 0;box-sizing:border-box}
button{cursor:pointer}button:hover{background:#eef5f3}small{color:#4b5a57}</style></head><body>${body}</body></html>`;

  function loginPage(params) {
    const hidden = [...params]
      .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
      .join('');
    const groups = Map.groupBy(
      people.values(),
      (p) => TENANT_NAMES[p.tenantId] ?? 'Group and platform',
    );
    const lists = [...groups]
      .map(
        ([name, list]) =>
          `<h2>${esc(name)}</h2>` +
          list
            .map(
              (p) =>
                `<form method="post" action="/authorize">${hidden}<button name="sub" value="${esc(p.sub)}">${esc(p.name)} <small>${esc(p.role.replace('_', ' '))}</small></button></form>`,
            )
            .join(''),
      )
      .join('');
    const signup = params.get('tenant_hint')
      ? `<h2>New pet owner</h2><form method="post" action="/authorize">${hidden}
         <label>Name <input name="new_name" required></label><label>Email <input name="new_email" type="email" required></label>
         <button>Create account</button></form>`
      : '';
    return page(
      'Development sign-in',
      `<h1>Development sign-in</h1><p>Choose who to sign in as.</p>${signup}${lists}`,
    );
  }

  function authorizePost(form) {
    const redirectUri = form.get('redirect_uri');
    if (!allowedRedirect(redirectUri)) return { status: 400, body: 'redirect_uri is not allowed' };
    if (form.get('code_challenge_method') !== 'S256' || !form.get('code_challenge')) {
      return { status: 400, body: 'PKCE with S256 is required' };
    }
    let sub = form.get('sub');
    if (form.get('new_email')) {
      const tenantId = CLINICS[form.get('tenant_hint')];
      if (!tenantId) return { status: 400, body: 'Unknown clinic' };
      sub = `dev|${createHash('sha256')
        .update(`${tenantId}${form.get('new_email')}`)
        .digest('hex')
        .slice(0, 16)}`;
      people.set(sub, {
        sub,
        name: form.get('new_name'),
        email: form.get('new_email'),
        role: 'pet_owner',
        tenantId,
        orgId: ORG,
      });
    }
    if (!people.has(sub)) return { status: 400, body: 'Unknown person' };
    const code = token();
    codes.set(code, {
      sub,
      sid: token(),
      family: token(),
      nonce: form.get('nonce'),
      clientId: form.get('client_id'),
      challenge: form.get('code_challenge'),
      redirectUri,
      expires: Date.now() + 60_000,
    });
    const url = new URL(redirectUri);
    url.searchParams.set('code', code);
    url.searchParams.set('state', form.get('state') ?? '');
    return { status: 302, headers: { location: url.toString() } };
  }

  async function tokenPost(form) {
    if (form.get('grant_type') === 'refresh_token') {
      const grant = redeemRefresh(form.get('refresh_token'));
      return grant ? await issue(grant) : null;
    }
    if (form.get('grant_type') !== 'authorization_code') return null;
    const grant = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const challenge = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url');
    if (!grant || grant.expires < Date.now()) return null;
    if (grant.challenge !== challenge || grant.redirectUri !== form.get('redirect_uri'))
      return null;
    return issue(grant);
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'cache-control': 'no-store', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body ?? null));
    };
    const json = (status, body) => send(status, body, { 'content-type': 'application/json' });
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);

    switch (`${req.method} ${url.pathname}`) {
      case 'GET /.well-known/openid-configuration':
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
          end_session_endpoint: `${issuer}/logout`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
        });
      case 'GET /jwks':
        return json(200, { keys: [jwk] });
      case 'GET /authorize':
        if (!allowedRedirect(url.searchParams.get('redirect_uri')))
          return send(400, 'redirect_uri is not allowed');
        return send(200, loginPage(url.searchParams), {
          'content-type': 'text/html; charset=utf-8',
        });
      case 'POST /authorize': {
        const r = authorizePost(form);
        return send(r.status, r.body ?? '', r.headers);
      }
      case 'POST /token': {
        const tokens = await tokenPost(form);
        return tokens ? json(200, tokens) : json(400, { error: 'invalid_grant' });
      }
      case 'GET /logout': {
        const target = url.searchParams.get('post_logout_redirect_uri');
        return allowedRedirect(target)
          ? send(302, '', { location: target })
          : send(200, 'Signed out');
      }
      default:
        return json(404, { error: 'not_found' });
    }
  });
}

if (import.meta.main) {
  if (process.env.NODE_ENV === 'production') {
    console.error('The development identity provider must not run in production.');
    process.exit(1);
  }
  const issuer = process.env.OIDC_ISSUER ?? 'http://localhost:4400';
  const server = await createIdp({
    issuer,
    audience: process.env.OIDC_AUDIENCE ?? 'https://api.vetos.local',
    namespace: process.env.OIDC_CLAIM_NAMESPACE ?? 'https://vetos.app/',
    redirectHosts: [
      process.env.WEB_URL ?? 'http://localhost:3000',
      process.env.PORTAL_URL ?? 'http://localhost:3001',
    ],
  });
  server.listen(Number(new URL(issuer).port || 4400), () =>
    console.log(`Development IdP on ${issuer}`),
  );
}
