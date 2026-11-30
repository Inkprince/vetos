import { type JWTVerifyGetKey, createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { type AuthClaims, parseClaims } from '../claims';

export interface TokenVerifierOptions {
  issuer: string;
  audience: string;
  namespace: string;
  /** Overrides remote key lookup, for tests. */
  keys?: JWTVerifyGetKey;
}

export type VerifyResult =
  { ok: true; claims: AuthClaims } | { ok: false; reason: 'expired' | 'invalid' };

/** Verifies signature, issuer, audience and expiry. Asymmetric algorithms only, so "none" and HMAC
 *  confusion attacks are rejected before any claim is read. */
export class TokenVerifier {
  private keys: JWTVerifyGetKey | undefined;

  constructor(private readonly options: TokenVerifierOptions) {
    this.keys = options.keys;
  }

  async verify(token: string): Promise<VerifyResult> {
    try {
      const { payload } = await jwtVerify(token, await this.keySet(), {
        issuer: [this.options.issuer, `${this.options.issuer.replace(/\/$/, '')}/`],
        audience: this.options.audience,
        algorithms: ['RS256', 'ES256'],
        clockTolerance: 5,
      });
      const claims = parseClaims(payload, this.options.namespace);
      return claims ? { ok: true, claims } : { ok: false, reason: 'invalid' };
    } catch (error) {
      return { ok: false, reason: error instanceof errors.JWTExpired ? 'expired' : 'invalid' };
    }
  }

  private async keySet(): Promise<JWTVerifyGetKey> {
    if (!this.keys) {
      const base = this.options.issuer.replace(/\/$/, '');
      const response = await fetch(`${base}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error(`OIDC discovery failed: ${response.status}`);
      const { jwks_uri } = (await response.json()) as { jwks_uri: string };
      this.keys = createRemoteJWKSet(new URL(jwks_uri));
    }
    return this.keys;
  }
}
