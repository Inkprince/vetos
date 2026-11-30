import { existsSync } from 'node:fs';
import { bootstrap, migrate, rollback } from './migrator';
import { seed } from './seeder';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env.local first.`);
  return value;
}

const loginFrom = (url: string, memberOf: 'vetos_app' | 'vetos_privileged') => {
  const { username, password } = new URL(url);
  return { user: decodeURIComponent(username), password: decodeURIComponent(password), memberOf };
};

const runBootstrap = () =>
  bootstrap(env('MIGRATION_DATABASE_URL'), [
    loginFrom(env('DATABASE_URL'), 'vetos_app'),
    loginFrom(env('PRIVILEGED_DATABASE_URL'), 'vetos_privileged'),
  ]);

const commands: Record<string, () => Promise<unknown>> = {
  bootstrap: runBootstrap,
  migrate: () => migrate(env('MIGRATION_DATABASE_URL')),
  rollback: () => rollback(env('MIGRATION_DATABASE_URL'), Number(process.argv[3] ?? 1)),
  seed: () => seed(env('MIGRATION_DATABASE_URL'), env('FIELD_ENCRYPTION_KEY')),
  reset: async () => {
    if (process.env['NODE_ENV'] === 'production')
      throw new Error('reset is not allowed in production');
    const url = env('MIGRATION_DATABASE_URL');
    await rollback(url, 1000);
    await runBootstrap();
    await migrate(url);
    return seed(url, env('FIELD_ENCRYPTION_KEY'));
  },
};

const command = commands[process.argv[2] ?? ''];
if (!command) {
  console.error(`Usage: cli <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
console.log(process.argv[2], 'done', (await command()) ?? '');
