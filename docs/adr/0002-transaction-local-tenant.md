# 0002. The tenant is set per transaction, never per session

**Status:** accepted

## Context

The PRD mentions `SET app.current_tenant_id` at the start of each session. It also asks for PgBouncer, which in
transaction mode gives the same server connection to a different client after every transaction. A session setting
would leak from one clinic's request to the next.

## Decision

`Database` runs all work in a transaction that starts with `set_config('app.current_tenant_id', $1, true)`. The scope
travels in `AsyncLocalStorage`. A query outside `asTenant()` or `asPrivileged()` throws.

## Consequences

- Three extra round trips on a single query. Measured cost is in [evidence](../evidence.md).
- Services never pass a tenant id around, so they cannot pass the wrong one.
- `Database.transaction` retries deadlocks, so side effects belong in `afterCommit`.
