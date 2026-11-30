# jobs

Job definitions (payload schema, retries, time limit), processors, the worker runtime, notification rules and PDF documents. Processors depend
on ports, so they run in tests with no network.

To add a job: define it in `definitions.ts`, write its processor, and make running it twice harmless. Give it a schedule in `SCHEDULES` or
enqueue it from `db.afterCommit`.
