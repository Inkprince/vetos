# 0005. Seven roles

**Status:** accepted

## Context

The PRD says six roles and lists two different sets. The feature list has Nurse and no Super Admin. The RBAC table has
Super Admin and no Nurse.

## Decision

Implement the union: super admin, group admin, clinic admin, vet, nurse, receptionist, pet owner. Nurses record
vaccinations, lab results, weights and files (`clinical:write`). Only vets write medical records (`records:write`).
Receptionists do not see clinical records.

The token's permissions can narrow what a role allows and never widen it. The database has the final word on role,
clinic and whether an account is active.

## Consequences

One extra role to maintain. The full matrix is in `libs/auth/src/roles.ts`.
