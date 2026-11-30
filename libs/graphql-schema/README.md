# graphql-schema

- `schema.graphql`: generated from the API. Do not edit.
- `src/operations/*.graphql`: every query and mutation the apps use.
- `src/generated`: codegen output.
- `@vetos/graphql-schema`: typed documents and the client. `/react`: `useGqlQuery`, `useGqlMutation`, `useMutationForm`. `/testing`: typed MSW
  handlers and fixtures.

```sh
npm run graphql:schema && npm run graphql:codegen
npx tsx libs/graphql-schema/src/schema-diff.ts old.graphql   # breaking-change check
```
