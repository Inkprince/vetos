import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { alias } from '../../vitest.shared';

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    name: 'ui',
    root: import.meta.dirname,
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
