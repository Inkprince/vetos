import { defineConfig } from 'vitest/config';
import { alias } from '../../vitest.shared';

export default defineConfig({
  resolve: { alias },
  test: {
    name: 'validators',
    root: import.meta.dirname,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
