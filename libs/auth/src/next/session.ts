import { type AuthClaims, decodeJwt, parseClaims } from '../claims';
import { type WebAuthConfig, cookieNames } from './config';

export interface CookieReader {
  get(name: string): { value: string } | undefined;
}

export interface ServerSession {
  claims: AuthClaims;
  accessToken: string;
  clinicId: string | null;
}

export function readSession(cookies: CookieReader, c: WebAuthConfig): ServerSession | null {
  const names = cookieNames(c);
  const accessToken = cookies.get(names.access)?.value;
  const payload = accessToken ? decodeJwt(accessToken) : null;
  const claims = payload ? parseClaims(payload, c.namespace) : null;
  if (!accessToken || !claims) return null;
  return { claims, accessToken, clinicId: cookies.get(names.clinic)?.value || null };
}

/** Server-component requests go straight to the API with the bearer token. */
export function serverHeaders(session: ServerSession | null): Record<string, string> {
  return {
    ...(session ? { authorization: `Bearer ${session.accessToken}` } : {}),
    ...(session?.clinicId ? { 'x-vetos-clinic-id': session.clinicId } : {}),
  };
}
