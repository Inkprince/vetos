# 0006. The Next.js apps hold the tokens

**Status:** accepted

## Context

Tokens must be in `HttpOnly`, `Secure`, `SameSite=Strict` cookies, and the API needs a bearer header.

## Decision

Each Next.js app is a backend for its frontend. The browser calls `/api/graphql` on the same origin; the app swaps the
cookie for a bearer token. Refresh happens only in `proxy.ts`, with one in-flight request per refresh token, because
rotating tokens may be redeemed once.

Two consequences of `SameSite=Strict` shaped the code:

- The sign-in flow cookie (state, nonce, PKCE verifier) is `Lax`, because it must survive the return from the IdP.
- The callback answers with a 200 page that navigates, not a redirect. A redirect would still belong to the IdP's
  cross-site navigation, and the browser would withhold the cookies it had just been given.

Mutations also need a signed double-submit CSRF token and a matching `Origin`.

## Consequences

The web tier is stateless. With several instances, two could redeem the same refresh token at once; the IdP's reuse
leeway (10 seconds) covers that.
