# 0015. Tooling versions and overrides

**Status:** accepted

- **TypeScript 5.9**, not 7: NestJS GraphQL and Nx do not support 7 yet.
- **Nx with run-commands** targets. The graph, caching, `affected` and module boundaries are Nx's; the tools are called
  directly, so a plugin never blocks an upgrade.
- **esbuild with SWC for decorated files** builds the API, because NestJS reads decorator metadata.
- **npm overrides** patch transitive advisories (OpenTelemetry, GraphQL Tools, minimatch). `npm audit` reports none.
- **Zod defaults are never put in a schema that is later made partial.** Zod 4 keeps them, so an update would reset every
  field it did not mention, allergies included. A test covers this.
