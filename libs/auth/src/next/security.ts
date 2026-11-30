import { hmacSign, hmacVerify } from '@vetos/utils/server';
import { randomToken } from './oidc';

/** Double-submit CSRF token, signed so a sibling subdomain cannot plant its own pair. */
export function createCsrfToken(secret: string): string {
  const value = randomToken(16);
  return `${value}.${hmacSign(secret, value)}`;
}

export function verifyCsrf(
  secret: string,
  cookie: string | undefined,
  header: string | null,
): boolean {
  if (!cookie || !header || cookie !== header) return false;
  const [value, signature] = cookie.split('.');
  return Boolean(value && signature && hmacVerify(secret, value, signature));
}

/** Fixed-window limiter. The IdP and the API enforce their own limits; this one stops floods early. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const now = this.now();
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    }
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.limit;
  }
}

export interface CspOptions {
  nonce: string;
  dev: boolean;
  connect?: string[];
  img?: string[];
}

export function contentSecurityPolicy(o: CspOptions): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${o.nonce}'`,
      "'strict-dynamic'",
      ...(o.dev ? ["'unsafe-eval'"] : []),
    ],
    // Inline style attributes position calendar blocks and chart marks; they cannot run script.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:', ...(o.img ?? [])],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...(o.connect ?? []), ...(o.dev ? ['ws:'] : [])],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'"],
    'base-uri': ["'self'"],
    'object-src': ["'none'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ');
}

export const STATIC_SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=(), payment=(), microphone=(self)',
  'cross-origin-opener-policy': 'same-origin',
};
