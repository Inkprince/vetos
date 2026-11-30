# Architecture decision records

Each record says what was decided, why, and what it costs.

| #                                        | Decision                                                        |
| ---------------------------------------- | --------------------------------------------------------------- |
| [0001](0001-shared-schema-rls.md)        | One database and schema, isolated by row-level security         |
| [0002](0002-transaction-local-tenant.md) | The tenant is set per transaction, never per session            |
| [0003](0003-privileged-policy.md)        | Cross-clinic access is a policy, not BYPASSRLS                  |
| [0004](0004-next16-react19.md)           | Next.js 16 and React 19 instead of React 18                     |
| [0005](0005-seven-roles.md)              | Seven roles                                                     |
| [0006](0006-bff-cookies.md)              | The Next.js apps hold the tokens                                |
| [0007](0007-dev-idp.md)                  | A development identity provider                                 |
| [0008](0008-field-encryption.md)         | Encrypted columns with a blind index                            |
| [0009](0009-database-guarantees.md)      | The database, not the application, enforces the important rules |
| [0010](0010-jobs.md)                     | Jobs: outbox, idempotent processors, dead letters               |
| [0011](0011-ports-adapters.md)           | Ports and adapters, with safe local defaults                    |
| [0012](0012-uploads.md)                  | Uploads go to quarantine first                                  |
| [0013](0013-graphql-contract.md)         | Code-first GraphQL, keyset pagination, deny by default          |
| [0014](0014-ui-choices.md)               | Native dialogs, hand-drawn charts, one form pattern             |
| [0015](0015-tooling.md)                  | Tooling versions and overrides                                  |
| [0016](0016-prd-interpretations.md)      | Smaller PRD interpretations                                     |
| [0017](0017-design-system.md)            | How the design system was combined                              |
| [0018](0018-desk-and-marketing.md)       | The clinic desk and the marketing pages                         |
| [0019](0019-demo-mode.md)                | A public demonstration on free hosting                          |
