import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'dev-idp',
    root: import.meta.dirname,
    environment: 'node',
    include: ['*.test.mjs'],
  },
});
