/** Runs the development identity provider on its own port. */
import { createIdp } from './idp.mjs';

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
