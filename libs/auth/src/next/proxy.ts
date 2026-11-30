import { type NextRequest, NextResponse } from 'next/server';
import { type AuthClaims, decodeJwt, parseClaims } from '../claims';
import type { Role } from '../roles';
import { REFRESH_MAX_AGE, type WebAuthConfig, cookieNames, cookieOptions } from './config';
import { clearSessionCookies, setTokenCookies } from './handlers';
import { type TokenSet, randomToken, refreshTokens } from './oidc';
import {
  STATIC_SECURITY_HEADERS,
  contentSecurityPolicy,
  createCsrfToken,
  verifyCsrf,
} from './security';

export interface ProxyOptions {
  config: () => WebAuthConfig;
  /** Reachable without a session. */
  isPublic: (path: string) => boolean;
  /** Longest matching prefix decides which roles may open a page. */
  routeRoles: Record<string, readonly Role[]>;
  defaultRoles: readonly Role[];
  csp?: () => { connect?: string[]; img?: string[] };
}

export function rolesFor(
  path: string,
  o: Pick<ProxyOptions, 'routeRoles' | 'defaultRoles'>,
): readonly Role[] {
  const match = Object.keys(o.routeRoles)
    .filter((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  return (match ? o.routeRoles[match] : undefined) ?? o.defaultRoles;
}

const claimsFrom = (token: string | undefined, c: WebAuthConfig): AuthClaims | null => {
  const payload = token ? decodeJwt(token) : null;
  return payload ? parseClaims(payload, c.namespace) : null;
};

/** Runs before every page and API route: refreshes tokens, gates routes by role, sets headers. */
export function createAuthProxy(o: ProxyOptions) {
  return async function proxy(request: NextRequest): Promise<NextResponse> {
    const c = o.config();
    const names = cookieNames(c);
    const path = request.nextUrl.pathname;
    const isApi = path.startsWith('/api/');
    const nonce = randomToken(16);
    const csp = contentSecurityPolicy({
      nonce,
      dev: process.env.NODE_ENV === 'development',
      ...(o.csp?.() ?? {}),
    });

    let tokens: TokenSet | null = null;
    let cleared = false;
    let claims = claimsFrom(request.cookies.get(names.access)?.value, c);
    const refresh = request.cookies.get(names.refresh)?.value;
    const isStale = !claims || claims.expiresAt * 1000 < Date.now() + 30_000;
    if (isStale && refresh && !path.startsWith('/api/auth/')) {
      try {
        tokens = await refreshTokens(c, refresh);
        claims = claimsFrom(tokens.accessToken, c);
      } catch {
        cleared = true;
        claims = null;
      }
    } else if (claims && claims.expiresAt * 1000 < Date.now()) {
      claims = null;
    }

    const finish = (response: NextResponse): NextResponse => {
      if (tokens) setTokenCookies(response, c, tokens);
      if (cleared) clearSessionCookies(response, c);
      for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) response.headers.set(k, v);
      response.headers.set('content-security-policy', csp);
      return response;
    };

    if (!claims && !o.isPublic(path)) {
      if (isApi) {
        return finish(
          NextResponse.json(
            {
              errors: [
                { message: 'Please sign in to continue.', extensions: { code: 'UNAUTHENTICATED' } },
              ],
            },
            { status: 401 },
          ),
        );
      }
      const login = new URL('/login', c.baseUrl);
      login.searchParams.set('returnTo', `${path}${request.nextUrl.search}`);
      return finish(NextResponse.redirect(login));
    }
    // Server components in this same request must see the new tokens, not the stale ones.
    const jar = new Map(request.cookies.getAll().map((k) => [k.name, k.value]));
    if (tokens) jar.set(names.access, tokens.accessToken);
    if (cleared) for (const n of [names.access, names.refresh]) jar.delete(n);
    const existing = jar.get(names.csrf);
    const csrf = verifyCsrf(c.sessionSecret, existing, existing ?? null)
      ? existing
      : createCsrfToken(c.sessionSecret);
    jar.set(names.csrf, csrf as string);

    const headers = new Headers(request.headers);
    headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    headers.set('x-nonce', nonce);
    headers.set('content-security-policy', csp);
    const refused =
      claims && !isApi && !o.isPublic(path) && !rolesFor(path, o).includes(claims.role);
    const response = refused
      ? NextResponse.rewrite(new URL('/forbidden', c.baseUrl), {
          status: 403,
          request: { headers },
        })
      : NextResponse.next({ request: { headers } });
    if (csrf !== existing) {
      response.cookies.set(
        names.csrf,
        csrf as string,
        cookieOptions(c, REFRESH_MAX_AGE, { httpOnly: false }),
      );
    }
    return finish(response);
  };
}
