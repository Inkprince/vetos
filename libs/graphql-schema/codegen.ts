import type { CodegenConfig } from '@graphql-codegen/cli';

const config: CodegenConfig = {
  schema: 'libs/graphql-schema/schema.graphql',
  documents: 'libs/graphql-schema/src/operations/**/*.graphql',
  generates: {
    'libs/graphql-schema/src/generated/graphql.ts': {
      plugins: ['typescript-operations', 'typed-document-node'],
      config: {
        scalars: { ID: 'string', DateTime: 'string', JSON: 'unknown' },
        enumsAsTypes: true,
        skipTypename: true,
        useTypeImports: true,
        dedupeFragments: true,
      },
    },
  },
};

export default config;
