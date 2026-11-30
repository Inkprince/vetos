# 0007. A development identity provider

**Status:** accepted

## Context

A reviewer must be able to run VetOS "without asking a single question". Auth0 needs an account and secrets.

## Decision

`infra/docker/dev-idp` is a small real OIDC provider: discovery, PKCE, RS256 tokens, refresh rotation with reuse
detection, logout. The apps use exactly the code they use with Auth0. It refuses to start when `NODE_ENV=production`,
and the API refuses a non-HTTPS issuer in production.

## Consequences

Nothing in the applications knows it exists. Passwords, MFA and social login are Auth0's and cannot be seen locally.
