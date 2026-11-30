# The public demonstration

Why it works this way: [ADR 0019](adr/0019-demo-mode.md). Nothing here is for real clinics. Production is [Azure](../infra/terraform).

| Part                    | Host                                                   | Settings                                                          |
| ----------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| Clinic app              | Vercel `vetos`                                         | Build `npx next build apps/web`, output `apps/web/.next`          |
| Portal and public pages | Vercel `vetos-portal`, <https://vetos-pets.vercel.app> | Build `npx next build apps/portal`, output `apps/portal/.next`    |
| API, worker, sign-in    | Render                                                 | [`render.yaml`](../render.yaml)                                   |
| Redis                   | Render Key Value                                       | [`render.yaml`](../render.yaml)                                   |
| PostgreSQL              | Neon                                                   | A database named `vetos_demo`, direct connection (not the pooler) |

Both Vercel projects use the repository root as their root directory, `npm ci`, Node 22 and the Next.js preset.

## Environment

Vercel, both projects: `DEMO_MODE=true`, `API_URL`, `API_PUBLIC_URL`, `WEB_URL`, `PORTAL_URL`, `OIDC_ISSUER` (the API address
followed by `/idp`), `OIDC_AUDIENCE`, `OIDC_CLIENT_ID`, `OIDC_CLAIM_NAMESPACE`, `SESSION_SECRET` (different in each project).
The portal also needs `PAYMENTS_PROVIDER=fake`.

Render: apply the blueprint, or create the same two services with the Render CLI. The values marked `sync: false` in the blueprint are yours to set. The three database URLs use the same database with different users:
the Neon owner for `MIGRATION_DATABASE_URL` (add `?sslmode=verify-full`), and two users of your choice for the others, which the API
creates with the passwords you give.

Use the same `OIDC_AUDIENCE` and `OIDC_CLAIM_NAMESPACE` everywhere.
