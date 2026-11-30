import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'apps/*/vitest.config.ts',
      'libs/*/vitest.config.ts',
      'infra/docker/dev-idp/vitest.config.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary', 'json', 'lcov', 'html'],
      reportsDirectory: './coverage',
      include: ['apps/*/src/**/*.{ts,tsx}', 'libs/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/*.d.ts',
        '**/generated/**',
        '**/testing/**',
        '**/index.ts',
        'apps/api/src/main.ts',
        'apps/api/src/worker.ts',
        'apps/api/src/generate-schema.ts',
        'apps/*/src/instrumentation.ts',
        'libs/db/src/cli.ts',
        'libs/graphql-schema/src/schema-diff.ts',
      ],
      thresholds: { statements: 90, branches: 80, functions: 88, lines: 90 },
    },
  },
});
