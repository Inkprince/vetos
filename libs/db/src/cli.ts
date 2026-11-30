import { existsSync } from 'node:fs';
import { bootstrap, migrate, rollback } from './migrator';
import { seed } from './seeder';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

/** In Azure the migration container reads its secrets itself, so none pass through the pipeline. */
async function loadKeyVaultSecrets(vault: string): Promise<void> {
  const { DefaultAzureCredential } = await import('@azure/identity');
  const { token } = await new DefaultAzureCredential().getToken('https://vault.azure.net/.default');
  const wanted = {
    MIGRATION_DATABASE_URL: 'migration-database-url',
    DATABASE_URL: 'database-url',
    PRIVILEGED_DATABASE_URL: 'privileged-database-url',
    FIELD_ENCRYPTION_KEY: 'field-encryption-key',
  };
  for (const [name, secret] of Object.entries(wanted)) {
    const response = await fetch(`${vault}/secrets/${secret}?api-version=7.4`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Key Vault refused ${secret}: ${response.status}`);
    process.env[name] = ((await response.json()) as { value: string }).value;
  }
}
const vault = process.env['KEY_VAULT_URL'];
if (vault) await loadKeyVaultSecrets(vault.replace(/\/$/, ''));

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
