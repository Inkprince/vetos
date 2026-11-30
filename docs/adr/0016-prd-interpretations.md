# 0016. Smaller PRD interpretations

**Status:** accepted

| PRD                                     | Choice                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Refresh tokens "invalidate the old one" | Done by the IdP. VetOS adds device sessions, remote sign-out and an optional single-session rule     |
| "Overdue tasks" notifications           | A completed visit with no medical record by the end of the day                                       |
| End of day "at close of business"       | Each clinic's own closing time, from its opening hours                                               |
| Reminder 24 hours before                | Not sent if the booking was made inside that window                                                  |
| Deposits and payment plans              | Deposits are payments; a plan splits the balance and moves the due date to its last instalment       |
| Data retention                          | Removed patients are scrubbed after the clinic's retention period; invoices and the audit trail stay |
| Mandatory documentation                 | Group-lockable rules for a diagnosis, and for a signed consent form before surgery                   |
| "Complicated account" for pet owners    | First sign-in creates the account; only a name and email are needed                                  |
| Dictated notes                          | Browser speech recognition where available                                                           |
| GraphQL response caching                | Dashboards are cached in Redis for 60 seconds; other reads are always fresh                          |
| Redis and Container Registry modules    | In Terraform's `database` and `compute` modules, to keep the PRD's folder list                       |
