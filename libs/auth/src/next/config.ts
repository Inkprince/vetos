import type { NextRequest } from 'next/server';

export interface WebAuthConfig {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  audience: string;
  namespace: string;
  baseUrl: string;
  apiUrl: string;
  sessionSecret: string;
  secure: boolean;
  /** Cookie prefix per app, so web and portal sessions never collide on one host. */
  cookiePrefix: string;
}

export function loadWebAuthConfig(app: 'web' | 'portal', env = process.env): WebAuthConfig {
  const need = (key: string): string => {
    const value = env[key];
    if (!value) throw new Error(`${key} is not set`);
    return value;
  };
  const baseUrl = need(app === 'web' ? 'WEB_URL' : 'PORTAL_URL');
  const secure = baseUrl.startsWith('https://');
  return {
    issuer: need('OIDC_ISSUER').replace(/\/$/, ''),
    clientId:
      (app === 'portal' ? env['OIDC_PORTAL_CLIENT_ID'] : undefined) ?? need('OIDC_CLIENT_ID'),
    clientSecret: env['OIDC_CLIENT_SECRET'] || null,
    audience: need('OIDC_AUDIENCE'),
    namespace: env['OIDC_CLAIM_NAMESPACE'] ?? '',
    baseUrl: baseUrl.replace(/\/$/, ''),
    apiUrl: need('API_URL').replace(/\/$/, ''),
    sessionSecret: need('SESSION_SECRET'),
    secure,
    cookiePrefix: `${secure ? '__Host-' : ''}vetos_${app}_`,
  };
}

export const cookieNames = (c: WebAuthConfig) => ({
  access: `${c.cookiePrefix}at`,
  refresh: `${c.cookiePrefix}rt`,
  idToken: `${c.cookiePrefix}it`,
  flow: `${c.cookiePrefix}flow`,
  csrf: `${c.cookiePrefix}csrf`,
  clinic: `${c.cookiePrefix}clinic`,
});

export const REFRESH_MAX_AGE = 7 * 24 * 60 * 60;

export function cookieOptions(c: WebAuthConfig, maxAge: number, overrides: object = {}) {
  return {
    httpOnly: true,
    secure: c.secure,
    sameSite: 'strict' as const,
    path: '/',
    maxAge,
    ...overrides,
  };
}

/** Only same-site relative paths, so `returnTo` can never become an open redirect. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !/^\/(?![/\\])/.test(value) || value.startsWith('/api/')) return '/';
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u001f\\]/.test(value) ? '/' : value;
}

export const clientIp = (request: NextRequest | Request): string =>
  request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
