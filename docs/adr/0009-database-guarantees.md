# 0009. The database enforces the rules that matter

**Status:** accepted

## Decision

| Rule                                                  | Enforced by                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| A vet is never double-booked                          | GiST exclusion constraint on `(vet_id, time range)`, across clinics |
| One live invoice per visit                            | Partial unique index                                                |
| A payment is recorded once                            | Unique idempotency key                                              |
| Invoice totals add up, and payments never exceed them | CHECK constraints                                                   |
| Payments and audit entries are never edited           | Privileges revoked, even from the privileged role                   |
| Patient-facing rows are never hard deleted            | DELETE revoked                                                      |
| Nobody becomes an administrator through the app       | RLS `WITH CHECK` on `users.role`                                    |

## Consequences

Under heavy contention an exclusion constraint can deadlock instead of failing. A trigger takes a per-person advisory
lock first, so competing bookings queue and the losers get an ordinary conflict message. The test suite found this.
