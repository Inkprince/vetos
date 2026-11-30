import { createHash, randomBytes } from 'node:crypto';
import type { WebAuthConfig } from './config';

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresIn: number;
}

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

const discoveryCache = new Map<string, Promise<Discovery>>();

export function discover(issuer: string): Promise<Discovery> {
  let cached = discoveryCache.get(issuer);
  if (!cached) {
    cached = fetch(`${issuer}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(5_000),
      cache: 'no-store',
    }).then((r) => {
      if (!r.ok) throw new Error(`OIDC discovery failed: ${r.status}`);
      return r.json() as Promise<Discovery>;
    });
    // A failed lookup must not be remembered.
    cached.catch(() => discoveryCache.delete(issuer));
    discoveryCache.set(issuer, cached);
  }
  return cached;
}

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const pkceChallenge = (verifier: string): string =>
  createHash('sha256').update(verifier).digest('base64url');

export interface AuthorizeParams {
  state: string;
  nonce: string;
  verifier: string;
  tenantHint?: string | null;
  signup?: boolean;
}

export async function authorizeUrl(c: WebAuthConfig, p: AuthorizeParams): Promise<string> {
  const url = new URL((await discover(c.issuer)).authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: c.clientId,
    redirect_uri: `${c.baseUrl}/api/auth/callback`,
    scope: 'openid profile email offline_access',
    audience: c.audience,
    state: p.state,
    nonce: p.nonce,
    code_challenge: pkceChallenge(p.verifier),
    code_challenge_method: 'S256',
    ...(p.tenantHint ? { tenant_hint: p.tenantHint } : {}),
    ...(p.signup ? { screen_hint: 'signup' } : {}),
  }).toString();
  return url.toString();
}

async function tokenRequest(c: WebAuthConfig, params: Record<string, string>): Promise<TokenSet> {
  const { token_endpoint } = await discover(c.issuer);
  const response = await fetch(token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c.clientId,
      ...(c.clientSecret ? { client_secret: c.clientSecret } : {}),
      ...params,
    }),
    signal: AbortSignal.timeout(8_000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Token endpoint returned ${response.status}`);
  const body = (await response.json()) as Record<string, unknown>;
  if (typeof body['access_token'] !== 'string')
    throw new Error('Token response had no access token');
  return {
    accessToken: body['access_token'],
    refreshToken: typeof body['refresh_token'] === 'string' ? body['refresh_token'] : null,
    idToken: typeof body['id_token'] === 'string' ? body['id_token'] : null,
    expiresIn: typeof body['expires_in'] === 'number' ? body['expires_in'] : 900,
  };
}

export const exchangeCode = (c: WebAuthConfig, code: string, verifier: string): Promise<TokenSet> =>
  tokenRequest(c, {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: `${c.baseUrl}/api/auth/callback`,
  });

const inFlight = new Map<string, Promise<TokenSet>>();

/**
 * Refresh tokens rotate, so a page that fires several requests at once must redeem one only once.
 * The result is shared for a few seconds, long enough for the browser to store the new cookie.
 */
export function refreshTokens(c: WebAuthConfig, refreshToken: string): Promise<TokenSet> {
  const existing = inFlight.get(refreshToken);
  if (existing) return existing;
  const request = tokenRequest(c, { grant_type: 'refresh_token', refresh_token: refreshToken });
  inFlight.set(refreshToken, request);
  const forget = () => inFlight.delete(refreshToken);
  request.then(() => setTimeout(forget, 10_000).unref(), forget);
  return request;
}

export async function logoutUrl(c: WebAuthConfig, idToken: string | null): Promise<string> {
  const { end_session_endpoint } = await discover(c.issuer);
  if (!end_session_endpoint) return c.baseUrl;
  const url = new URL(end_session_endpoint);
  url.searchParams.set('client_id', c.clientId);
  url.searchParams.set('post_logout_redirect_uri', c.baseUrl);
  if (idToken) url.searchParams.set('id_token_hint', idToken);
  return url.toString();
}
