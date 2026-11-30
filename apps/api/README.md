# api

NestJS GraphQL API and background worker.

- `src/modules/*`: one folder per domain, each with types, repository, service and resolver. Resolvers call services, services call
  repositories, repositories call `Database`. No layer is skipped.
- `src/common`: request context, loaders, errors, limits, metrics.
- `src/adapters`: implementations of the ports. `infrastructure.module.ts` chooses between them.
- `src/main.ts` is the API, `src/worker.ts` the worker. `RUN_WORKER_IN_API=false` separates them.

| Module                                                                    | What it does                                                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| tenancy                                                                   | Clinics, settings cascade, identity, sessions, request context |
| staff                                                                     | Staff, rosters, leave                                          |
| patients                                                                  | Patients and owners                                            |
| appointments                                                              | Calendar, slots, conflicts, walk-ins                           |
| medical                                                                   | Records, treatments, vaccinations, labs, templates, files      |
| billing                                                                   | Invoices, payments, plans, price list, reconciliation          |
| portal                                                                    | What pet owners can do                                         |
| messaging, notifications, reporting, jobs, audit, health, files, payments | As named                                                       |

`npx nx serve api` builds and restarts on change. `npx nx schema api` regenerates the schema. Tests in `test/` run over HTTP against a
real database.
