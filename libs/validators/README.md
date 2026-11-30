# validators

Zod schemas shared by the forms and the API, so both give the same messages. Never put `.default()` in a schema that is later made
partial; see [ADR 0015](../../docs/adr/0015-tooling.md).
