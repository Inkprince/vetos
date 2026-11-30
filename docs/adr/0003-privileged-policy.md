# 0003. Cross-clinic access is a policy, not BYPASSRLS

**Status:** accepted

## Context

Group reports and platform administration read across clinics. The PRD calls for a privileged connection that bypasses
RLS. `BYPASSRLS` needs a superuser-like grant that managed PostgreSQL does not always allow.

## Decision

A second role, `vetos_privileged`, has an explicit `USING (true)` policy on each table. It has its own pool and
credentials. Repository methods that use it are named `privileged…`, or sit inside `asPrivileged()`.

Privilege is used where it is needed and no further: a group admin looking at one clinic's dashboard runs in that
clinic's RLS scope. The privileged role still cannot edit payments or the audit trail.

## Consequences

Works on any PostgreSQL. Cross-tenant reads are easy to find in review: search for `rivileged`.
