# db

`Database` (tenant and privileged scopes, transactions, `afterCommit`), hand-written migrations, seeds and test databases.

```sh
npm run db:bootstrap   # login roles
npm run db:migrate
npm run db:rollback    # one step; pass a number for more
npm run db:seed
npm run db:reset       # all of the above, from nothing
```

Migrations come in `NNNN_name.up.sql` / `.down.sql` pairs, run in one transaction each under an advisory lock, and are checksummed. New tenant
tables call `app.track_updates` and `app.enable_tenant_rls`; a test fails if they do not.

`@vetos/db/testing` creates a seeded throwaway database per suite.
