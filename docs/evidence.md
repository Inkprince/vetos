# Evidence

Figures measured on 30 November 2026 on an Apple silicon laptop (10 cores, 16 GB) with PostgreSQL 16 and Redis 7 local.
They show the shape of the system. They are not Azure figures. The latency figures predate the design work, which did not touch those queries.

## Tests

| Suite                                                                    | Result                                                    |
| ------------------------------------------------------------------------ | --------------------------------------------------------- |
| Unit, component, integration and API (Vitest, real PostgreSQL and Redis) | 600 passed                                                |
| End-to-end, accessibility, responsive (Playwright, Chromium)             | 22 passed                                                 |
| Line coverage                                                            | 95.1% (statements 94.3%, branches 85.8%, functions 91.9%) |
| `npm audit`                                                              | 0 vulnerabilities                                         |
| `terraform validate`, `actionlint`                                       | clean                                                     |

| Project              | Lines |
| -------------------- | ----- |
| utils, validators    | 100%  |
| ui                   | 99.7% |
| auth                 | 99.0% |
| jobs, graphql-schema | 98.9% |
| db                   | 96.0% |
| api                  | 95.7% |
| portal               | 95.0% |
| web                  | 90.6% |

Not counted: process entry points, generated code, index files, test helpers.

## API latency

`node scripts/load-test.mjs 90 20`: 20 concurrent callers, seeded database. Target: P95 under 200 ms.

| Query                                              | P50   | P95    | P99    |
| -------------------------------------------------- | ----- | ------ | ------ |
| Appointments, one day, with patient, owner and vet | 46 ms | 140 ms | 143 ms |
| Patients, first page, with owner                   | 22 ms | 29 ms  | 32 ms  |
| Patient record                                     | 22 ms | 32 ms  | 35 ms  |
| Medical history, decrypted                         | 28 ms | 35 ms  | 39 ms  |
| Invoices, first page                               | 26 ms | 32 ms  | 36 ms  |
| Clinic dashboard, 30 days (cached for 60 s)        | 8 ms  | 34 ms  | 35 ms  |

The first row includes the cold start of the process, because it runs first.

## What the tests found

Kept here because they explain parts of the design.

| Found by                | Problem                                                                                     | Fix                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Audit-trail test        | Editing a patient reset fields it did not mention, allergies included, through Zod defaults | Defaults only in creation schemas                         |
| Concurrent booking test | PostgreSQL could deadlock instead of reporting a conflict                                   | Per-person lock trigger, bounded retry                    |
| Invoice test            | Lines saved together sorted arbitrarily                                                     | Statement timestamps                                      |
| API run                 | NestJS printed raw errors, with personal data, outside the redacting logger                 | Own exception filter                                      |
| Staff test              | RLS hid staff assignments from their home clinic                                            | Privileged read by ids RLS had already allowed            |
| Axe                     | A button's accessible name did not contain its visible text                                 | Renamed                                                   |
| Looking at a phone      | The portal hero's text crossed its artwork, which axe cannot see                            | Artwork moves below the text on small screens             |
| Second Playwright run   | Two flows failed on data left by the first, so a CI retry would fail too                    | Unique text per run, and a free calendar slot             |
| Today test              | A visit moved to another group took keyboard focus away with it                             | Focus follows the card                                    |
| Page test               | "run the" and "whole clinic" were read as one word                                          | Real spaces between headline lines                        |
| Review                  | Firefox is known not to drag a `<button>` (not run here)                                    | Calendar events are focusable elements with a button role |

## Not verified

- The Docker images build in CI and have not been run. Nothing has been deployed to Azure. The public demonstration runs on Vercel,
  Render and Neon instead ([demo](demo.md)); the key flows, access control and accessibility suites pass against it.
- SendGrid, Twilio, Stripe, Auth0, Salesforce, ClamAV and Azure Blob adapters are tested against mocks only (ClamAV against a local socket).
- Playwright ran on Chromium. Firefox and Safari were not run.
