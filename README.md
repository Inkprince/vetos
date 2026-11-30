# VetOS

Veterinary clinic management for groups of clinics: appointments, patient records, billing, staff and
reporting for the clinic, and a portal where pet owners book, read visit summaries and pay.

Each clinic is a tenant. PostgreSQL row-level security keeps its data apart from every other clinic's, and
integration tests prove it under concurrent load.

## Try it

| Site                    | Address                           | Sign in as                                                                    |
| ----------------------- | --------------------------------- | ----------------------------------------------------------------------------- |
| Pet owners, and clinics | <https://vetos-pets.vercel.app>   | David Marsh                                                                   |
| Clinic app              | <https://vetos-clinic.vercel.app> | Sarah Lindqvist, Dr James Whitlock, Grace Pham or Michelle Okafor (see below) |

The data is made up and resets at least daily. The first visit after a quiet spell takes about a minute, because the
free host sleeps. [How the demo is hosted](docs/demo.md).

## Run it

You need Node 22.13 or later and Docker (or your own PostgreSQL 16 and Redis 7).

```sh
npm ci
cp .env.example .env.local
docker compose -f infra/docker/docker-compose.yml up -d
npm run db:reset      # roles, migrations and two demo clinics
npm run build
npm run dev           # IdP 4400, API 4000, clinic app 3000, portal 3001
```

Open <http://localhost:3000> for the clinic app and <http://localhost:3001> for the portal. The development
identity provider lists everyone you can sign in as. Good first choices:

| Person            | Role               | What to look at                                                |
| ----------------- | ------------------ | -------------------------------------------------------------- |
| Dr James Whitlock | Veterinarian       | Today, a patient record, recording a visit                     |
| Sarah Lindqvist   | Clinic admin       | Reports, roster, staff, settings, audit trail, background jobs |
| Grace Pham        | Receptionist       | Calendar, walk-ins, invoices and payments                      |
| Michelle Okafor   | Group admin        | Group dashboard, clinics, policies, switching clinic           |
| David Marsh       | Pet owner (portal) | Booking, visit summaries, paying an invoice                    |

No external account is needed. Email and SMS are logged, files go to `.data/`, and card payments use a local test
page. Set the provider variables in `.env.local` to use SendGrid, Twilio, Stripe, Azure Blob Storage, ClamAV,
Auth0 or Salesforce. Production refuses to start on a development adapter.

## Check it

```sh
npm run lint && npm run typecheck
npm run test:coverage   # needs PostgreSQL and Redis
npm run e2e             # needs npm run build and npm run db:reset
node scripts/load-test.mjs 90 20
```

Tests use `TEST_ADMIN_DATABASE_URL` and `TEST_REDIS_URL`, defaulting to the Compose ports. Each suite creates and
drops its own database. Put other values in `.env.test.local`.

## How it is laid out

```
apps/web       Next.js clinic app          libs/ui              components, charts, design tokens
apps/portal    Next.js pet owner portal    libs/graphql-schema  schema, operations, typed client, hooks
apps/api       NestJS GraphQL API, worker  libs/validators      Zod schemas used by both sides
infra/docker   images, Compose, dev IdP    libs/db              client, SQL migrations, seeds
infra/terraform  Azure                     libs/auth            roles, guards, OIDC session handling
docs           ADRs, API, runbooks         libs/jobs            job definitions, processors, PDFs
e2e            Playwright                  libs/utils           money, time, settings, crypto, logging
```

```mermaid
flowchart LR
  browser[Browser] -->|httpOnly cookies| bff[Next.js apps]
  browser <-->|signed URLs| blob[Blob Storage]
  bff -->|OIDC + PKCE| idp[Identity provider]
  bff -->|bearer token| api[NestJS GraphQL API]
  api -->|RLS-scoped role via PgBouncer| pg[(PostgreSQL)]
  api --> redis[(Redis)]
  worker[Worker] --> redis
  worker --> pg
  worker --> blob
  worker --> ext[SendGrid, Twilio, ClamAV, Salesforce]
  stripe[Stripe] -->|signed webhook| api
```

## Read next

- [Architecture decisions](docs/adr/README.md), including where the PRD was ambiguous and what was chosen
- [API guide](docs/api/README.md)
- [Threat model and OWASP review](docs/security.md)
- [Performance and test evidence](docs/evidence.md)
- [Runbooks](docs/runbooks/README.md)
- [Deploying to Azure](infra/terraform/README.md)
- [Auth0 set-up](docs/auth0/README.md)

## Working on it

Commits follow [Conventional Commits](https://www.conventionalcommits.org); a hook checks them. After changing a
resolver run `npm run graphql:schema && npm run graphql:codegen`. Migrations are hand-written SQL pairs in
`libs/db/migrations`; never edit one that has been applied, because the runner checks.
