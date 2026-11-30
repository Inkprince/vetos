import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { alias } from '../../vitest.shared';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      ...alias,
      { find: /^@\/(.*)$/, replacement: `${fileURLToPath(new URL('./src', import.meta.url))}/$1` },
      {
        find: /^server-only$/,
        replacement: fileURLToPath(new URL('./test/empty.ts', import.meta.url)),
      },
    ],
  },
  test: {
    name: 'portal',
    root: import.meta.dirname,
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    testTimeout: 15_000,
  },
});
