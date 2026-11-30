# 0001. One database and schema, isolated by row-level security

**Status:** accepted

## Context

The PRD asks for a shared database and schema. Application code will sometimes forget a `WHERE tenant_id`.

## Decision

Every tenant table has `tenant_id`, RLS enabled **and forced**, and one policy:
`tenant_id = app.tenant_id()`. `app.tenant_id()` is NULL when nothing is set, so a missing context returns no rows.

Foreign key checks bypass RLS, so a row could still point at another clinic's parent. Tenant tables therefore use
composite keys: `FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id)`.

## Consequences

- A forgotten filter returns less data, never someone else's.
- Every tenant table carries an extra unique index.
- `libs/db/src/db.test.ts` checks every table for RLS, so a new table without it fails the build.
