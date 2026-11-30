import { type NextRequest, NextResponse } from 'next/server';
import { decodeJwt, parseClaims } from '../claims';
import {
  REFRESH_MAX_AGE,
  type WebAuthConfig,
  clientIp,
  cookieNames,
  cookieOptions,
  safeReturnTo,
} from './config';
import { type TokenSet, authorizeUrl, exchangeCode, logoutUrl, randomToken } from './oidc';
import { RateLimiter, verifyCsrf } from './security';

const loginLimiter = new RateLimiter(20, 60_000);

interface Flow {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

export function setTokenCookies(response: NextResponse, c: WebAuthConfig, tokens: TokenSet): void {
  const names = cookieNames(c);
  response.cookies.set(names.access, tokens.accessToken, cookieOptions(c, tokens.expiresIn));
  if (tokens.refreshToken) {
    response.cookies.set(names.refresh, tokens.refreshToken, cookieOptions(c, REFRESH_MAX_AGE));
  }
  if (tokens.idToken) {
    response.cookies.set(names.idToken, tokens.idToken, cookieOptions(c, REFRESH_MAX_AGE));
  }
}

export function clearSessionCookies(response: NextResponse, c: WebAuthConfig): void {
  const names = cookieNames(c);
  for (const name of [names.access, names.refresh, names.idToken, names.clinic, names.flow]) {
    response.cookies.set(name, '', cookieOptions(c, 0));
  }
}

export async function handleLogin(request: NextRequest, c: WebAuthConfig): Promise<NextResponse> {
  if (!loginLimiter.allow(clientIp(request))) {
    return NextResponse.json(
      { error: 'Too many sign-in attempts. Try again in a minute.' },
      { status: 429 },
    );
  }
  const params = request.nextUrl.searchParams;
  const flow: Flow = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(48),
    returnTo: safeReturnTo(params.get('returnTo')),
  };
  const response = NextResponse.redirect(
    await authorizeUrl(c, {
      ...flow,
      tenantHint: params.get('clinic'),
      signup: params.get('signup') === '1',
    }),
  );
  // Lax, unlike the session cookies: this one must survive the cross-site return from the IdP.
  response.cookies.set(
    cookieNames(c).flow,
    Buffer.from(JSON.stringify(flow)).toString('base64url'),
    cookieOptions(c, 600, { sameSite: 'lax' }),
  );
  return response;
}

function readFlow(raw: string | undefined): Flow | null {
  if (!raw) return null;
  try {
    const flow = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Flow>;
    return flow.state && flow.nonce && flow.verifier
      ? { ...(flow as Flow), returnTo: safeReturnTo(flow.returnTo) }
      : null;
  } catch {
    return null;
  }
}

export async function handleCallback(
  request: NextRequest,
  c: WebAuthConfig,
): Promise<NextResponse> {
  const fail = (reason: string) => {
    const response = NextResponse.redirect(`${c.baseUrl}/login?error=${reason}`);
    response.cookies.set(cookieNames(c).flow, '', cookieOptions(c, 0, { sameSite: 'lax' }));
    return response;
  };
  const params = request.nextUrl.searchParams;
  const flow = readFlow(request.cookies.get(cookieNames(c).flow)?.value);
  const code = params.get('code');
  if (!flow || !code || params.get('state') !== flow.state) return fail('state');

  let tokens: TokenSet;
  try {
    tokens = await exchangeCode(c, code, flow.verifier);
  } catch {
    return fail('exchange');
  }
  if (!tokens.idToken || decodeJwt(tokens.idToken)?.['nonce'] !== flow.nonce) return fail('nonce');
  const payload = decodeJwt(tokens.accessToken);
  if (!payload || !parseClaims(payload, c.namespace)) return fail('access');

  // A redirect here would still be part of the IdP's cross-site navigation, and the browser would
  // withhold the SameSite=Strict cookies just set. A 200 page starts a fresh same-site navigation.
  const target = flow.returnTo
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;');
  const response = new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Signing in</title><meta http-equiv="refresh" content="0;url=${target}"></head><body><a href="${target}">Continue to VetOS</a></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
  setTokenCookies(response, c, tokens);
  response.cookies.set(cookieNames(c).flow, '', cookieOptions(c, 0, { sameSite: 'lax' }));
  return response;
}

export async function handleLogout(request: NextRequest, c: WebAuthConfig): Promise<NextResponse> {
  const form = await request.formData().catch(() => null);
  const token = form?.get('csrf');
  const names = cookieNames(c);
  if (
    !verifyCsrf(
      c.sessionSecret,
      request.cookies.get(names.csrf)?.value,
      typeof token === 'string' ? token : request.headers.get('x-csrf-token'),
    )
  ) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 403 });
  }
  let target = c.baseUrl;
  try {
    target = await logoutUrl(c, request.cookies.get(names.idToken)?.value ?? null);
  } catch {
    // The IdP is unreachable; the local session still ends.
  }
  const response = NextResponse.redirect(target, 303);
  clearSessionCookies(response, c);
  return response;
}

/** Same-origin GraphQL endpoint: swaps the httpOnly cookie for a bearer token, so the browser's
 *  JavaScript never holds a credential. */
export async function handleGraphQL(request: NextRequest, c: WebAuthConfig): Promise<Response> {
  const names = cookieNames(c);
  const origin = request.headers.get('origin');
  const csrfOk = verifyCsrf(
    c.sessionSecret,
    request.cookies.get(names.csrf)?.value,
    request.headers.get('x-csrf-token'),
  );
  if (!csrfOk || (origin && origin !== c.baseUrl)) {
    return NextResponse.json(
      { errors: [{ message: 'Invalid request.', extensions: { code: 'FORBIDDEN' } }] },
      { status: 403 },
    );
  }
  const body = await request.text();
  if (body.length > 1_000_000) return NextResponse.json({ error: 'Too large' }, { status: 413 });

  const access = request.cookies.get(names.access)?.value;
  const clinic = request.cookies.get(names.clinic)?.value;
  const upstream = await fetch(`${c.apiUrl}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-request-id': request.headers.get('x-request-id') ?? randomToken(12),
      'user-agent': request.headers.get('user-agent') ?? 'unknown',
      'x-forwarded-for': clientIp(request),
      ...(access ? { authorization: `Bearer ${access}` } : {}),
      ...(clinic ? { 'x-vetos-clinic-id': clinic } : {}),
    },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!upstream) {
    return NextResponse.json(
      {
        errors: [
          {
            message: 'VetOS is unavailable right now. Try again shortly.',
            extensions: { code: 'INTERNAL_ERROR' },
          },
        ],
      },
      { status: 503 },
    );
  }
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/** Remembers which clinic a group admin or multi-clinic vet is working in. The API re-checks it. */
export async function handleSelectClinic(
  request: NextRequest,
  c: WebAuthConfig,
): Promise<NextResponse> {
  const names = cookieNames(c);
  const header = request.headers.get('x-csrf-token');
  if (!verifyCsrf(c.sessionSecret, request.cookies.get(names.csrf)?.value, header)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { clinicId?: unknown };
  const clinicId = typeof body.clinicId === 'string' ? body.clinicId : '';
  if (clinicId && !/^[0-9a-f-]{36}$/i.test(clinicId)) {
    return NextResponse.json({ error: 'Invalid clinic' }, { status: 400 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(names.clinic, clinicId, cookieOptions(c, clinicId ? REFRESH_MAX_AGE : 0));
  return response;
}
