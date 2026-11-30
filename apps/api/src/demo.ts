import type { IncomingMessage, ServerResponse } from 'node:http';
import { bootstrap, migrate, rollback, seed } from '@vetos/db';
import { Redis } from 'ioredis';
import type { Config } from './config';

const DAY_MS = 24 * 60 * 60 * 1000;

const login = (url: string, memberOf: 'vetos_app' | 'vetos_privileged') => {
  const { username, password } = new URL(url);
  return { user: decodeURIComponent(username), password: decodeURIComponent(password), memberOf };
};

/**
 * Rebuilds the demonstration from nothing. It runs before the API listens, so no visitor sees it half done,
 * and every start has a full day of appointments dated today. The config has checked the database's name.
 */
export async function resetDemo(c: Config): Promise<void> {
  const url = c.MIGRATION_DATABASE_URL;
  if (c.DEMO_MODE !== 'true' || !url) throw new Error('Not in demo mode');
  await rollback(url, 1000);
  await bootstrap(url, [
    login(c.DATABASE_URL, 'vetos_app'),
    login(c.PRIVILEGED_DATABASE_URL, 'vetos_privileged'),
  ]);
  await migrate(url);
  await seed(url, c.FIELD_ENCRYPTION_KEY);

  // Queued jobs and cached dashboards describe rows that no longer exist.
  const redis = new Redis(c.REDIS_URL);
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

/** The development sign-in, served by the API so the demonstration needs one host. */
export async function demoSignIn(
  c: Config,
): Promise<(req: IncomingMessage, res: ServerResponse) => Promise<void>> {
  // eslint-disable-next-line @nx/enforce-module-boundaries -- one sign-in for development and the demonstration
  const { createIdpHandler } = await import('../../../infra/docker/dev-idp/idp.mjs');
  return createIdpHandler({
    issuer: c.OIDC_ISSUER,
    audience: c.OIDC_AUDIENCE,
    namespace: c.OIDC_CLAIM_NAMESPACE,
    redirectHosts: [c.WEB_URL, c.PORTAL_URL],
    title: 'VetOS demo sign-in',
    note: 'Everyone here is made up, and so is their data. Please do not enter real details.',
  });
}

/** A host that never sleeps still gets a fresh demonstration every day: it restarts the process. */
export const restartDaily = (stop: () => void): NodeJS.Timeout => setTimeout(stop, DAY_MS).unref();
