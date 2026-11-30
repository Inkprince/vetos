# Runbooks

Start with `GET /health` on the API: it names the failing dependency and the running version. Then find the request id in
Log Analytics.

```kusto
AppServiceConsoleLogs
| extend log = parse_json(ResultDescription)
| where log.level == "error" and TimeGenerated > ago(30m)
| project TimeGenerated, log.action, log.requestId, log.error
```

Escalation, every runbook: on-call engineer, then platform lead after 15 minutes, then Azure support (severity A) if a managed
service is at fault.

## Database connections exhausted

**Symptoms.** Alert `database-pool`. Slow pages, then `INTERNAL_ERROR`. `/health` shows the database down or slow.

**Verify.** In Azure, Flexible Server metric _Active connections_. In the database: `SELECT state, count(*) FROM pg_stat_activity GROUP BY 1;`

**Fix.**

1. Long transactions: `SELECT pid, now() - xact_start, query FROM pg_stat_activity WHERE state <> 'idle' ORDER BY 2 DESC LIMIT 10;` then `SELECT pg_terminate_backend(pid)`.
2. Confirm the apps use port 6432 (PgBouncer).
3. Scale in if autoscale ran away: instances × `DATABASE_POOL_MAX` × 2 pools must fit the pooler.
4. Scale the server up as a last resort; it restarts.

## Identity provider outage

**Symptoms.** Nobody can sign in. People already signed in carry on until their 15-minute token needs refreshing.
`/health` is `degraded`.

**Verify.** `curl $OIDC_ISSUER/.well-known/openid-configuration`, and status.auth0.com.

**Fix.** Nothing to restart. Tell clinics to stay signed in and not to close the app. Phone bookings go on paper and into the calendar
afterwards. Do not lengthen token lifetimes as a workaround.

## Redis failover

**Symptoms.** A minute of job errors, dashboards slower (the cache is bypassed), rate limits not applied.

**Verify.** Redis metric _Errors: Failover_. `/health` shows Redis down, then up.

**Fix.** Workers reconnect by themselves. If jobs stay `active` with no progress for five minutes, restart the worker app; jobs are safe
to repeat. The five-minute sweep queues any notification that was lost.

## Blob Storage throttling

**Symptoms.** Uploads fail or stay on "Checking for viruses". `attachment.process` retries in the logs.

**Verify.** Storage metric _Transactions_ split by response type: `ServerBusyError` or `ThrottlingError`.

**Fix.** Wait: retries back off, and a scan every 30 minutes picks up stalled files. Pause bulk imports. Files that ran out of retries are in
Settings, Background jobs; choose _Run again_.

## Reminders have stopped

**Symptoms.** Critical alert `reminders-stopped`.

**Verify.** Settings, Background jobs: is _Waiting_ growing? Is the worker healthy? Are SendGrid and Twilio up?

**Fix.**

1. Worker down: restart `vetos-<env>-worker`.
2. Provider down: the circuit breaker is open and retries continue for about 21 minutes. After that, _Run again_ on each failed job.
3. Nothing was due: no appointments tomorrow. Confirm in the calendar and close the alert.

## A bad release

**Fix.** Run the _Rollback_ workflow with no tag: it swaps the previous release back in seconds. Migrations are backward compatible for one
release, so the schema stays. If the migration itself is at fault, run `cli.js rollback 1` from the new image, then swap.

## Suspected cross-clinic exposure

Treat as severity 1. Suspend the affected clinics (Group, Clinics). Export the audit trail and logs for the period before anything else.
Run the isolation tests against the deployed commit. Tell the privacy officer: Australian law gives 30 days to assess a notifiable breach.

---

After any severity 1 or 2, complete the [post-incident review](post-incident-template.md) within five working days.
