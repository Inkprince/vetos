import { existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const env = path.join(root, '.env.local');
if (existsSync(env)) process.loadEnvFile(env);

/** @type {import('next').NextConfig} */
export default {
  output: 'standalone',
  outputFileTracingRoot: root,
  turbopack: { root },
  poweredByHeader: false,
  reactStrictMode: true,
  // `next dev` would otherwise write AGENTS.md into the repository.
  agentRules: false,
  experimental: { optimizePackageImports: ['lucide-react', '@vetos/ui'] },
};
