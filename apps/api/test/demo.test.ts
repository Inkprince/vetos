import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ADMIN_URL } from '@vetos/db/testing';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { demoSignIn, resetDemo } from '../src/demo';

describe('demo mode', () => {
  const db = 'postgres://u:p@h/vetos_demo';
  const base = {
    NODE_ENV: 'production',
    DEMO_MODE: 'true',
    DATABASE_URL: db,
    PRIVILEGED_DATABASE_URL: db,
    MIGRATION_DATABASE_URL: db,
    REDIS_URL: 'redis://r',
    FIELD_ENCRYPTION_KEY: 'x',
    FILE_SIGNING_SECRET: 'x'.repeat(16),
    OIDC_ISSUER: 'https://a.test/idp',
    OIDC_AUDIENCE: 'a',
    API_PUBLIC_URL: 'https://a.test',
    WEB_URL: 'https://w.test',
    PORTAL_URL: 'https://p.test',
  };
  it('allows the local adapters in production', () => {
    expect(loadConfig(base)).toMatchObject({ DEMO_MODE: 'true', EMAIL_PROVIDER: 'log' });
  });
  it('never reaches real people, and never wipes a database that was not named for it', () => {
    expect(() =>
      loadConfig({ ...base, EMAIL_PROVIDER: 'sendgrid', SENDGRID_API_KEY: 'k' }),
    ).toThrow('EMAIL_PROVIDER: Must be "log" in demo mode');
    for (const key of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'PRIVILEGED_DATABASE_URL']) {
      expect(() => loadConfig({ ...base, [key]: 'postgres://u:p@h/vetos' })).toThrow(
        `${key}: Must name a database ending in "_demo"`,
      );
    }
    expect(() => loadConfig({ ...base, MIGRATION_DATABASE_URL: '' })).toThrow('_demo');
    expect(() => loadConfig({ ...base, OIDC_ISSUER: 'https://idp.test' })).toThrow('/idp');
    expect(() =>
      loadConfig({ ...base, API_PUBLIC_URL: 'http://a.test', OIDC_ISSUER: 'http://a.test/idp' }),
    ).toThrow('https');
  });
  it('refuses to reset outside demo mode', async () => {
    await expect(
      resetDemo(loadConfig({ ...base, DEMO_MODE: 'false', NODE_ENV: 'test' })),
    ).rejects.toThrow('Not in demo mode');
  });
  it('signs people in for its own two sites only', async () => {
    const handle = await demoSignIn(loadConfig(base));
    const server = createServer((req, res) => void handle(req, res));
    await new Promise<void>((r) => server.listen(0, r));
    const at = `http://localhost:${(server.address() as AddressInfo).port}`;
    const page = await fetch(`${at}/authorize?redirect_uri=https://w.test/api/auth/callback`);
    expect(await page.text()).toContain('action="https://a.test/idp/authorize"');
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect((await fetch(`${at}/authorize?redirect_uri=https://evil.test`)).status).toBe(400);
    const big = await fetch(`${at}/token`, { method: 'POST', body: 'x'.repeat(50_000) }).catch(
      () => null,
    );
    expect(big === null || big.status === 413).toBe(true);
    await new Promise((r) => server.close(r));
  });
  it('rebuilds everything from nothing, twice', async () => {
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    const name = `vetos_${randomUUID().slice(0, 8)}_demo`;
    const as = (user?: string) => {
      const url = new URL(ADMIN_URL);
      url.pathname = `/${name}`;
      if (user) [url.username, url.password] = [user, 'pw_For_Tests_1'];
      return url.toString();
    };
    // A Redis database of its own: the reset empties it.
    const redis = new URL(process.env['TEST_REDIS_URL'] ?? 'redis://localhost:6379');
    redis.pathname = '/9';
    const config = loadConfig({
      ...base,
      NODE_ENV: 'test',
      MIGRATION_DATABASE_URL: as(),
      DATABASE_URL: as(`${name}_app`),
      PRIVILEGED_DATABASE_URL: as(`${name}_priv`),
      REDIS_URL: redis.toString(),
      FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    await admin.query(`CREATE DATABASE ${name}`);
    try {
      await resetDemo(config);
      const client = new pg.Client({ connectionString: as() });
      await client.connect();
      const count = async () =>
        (await client.query<{ n: string }>('SELECT count(*) AS n FROM patients')).rows[0]?.n;
      const seeded = await count();
      expect(Number(seeded)).toBeGreaterThan(0);
      await client.query('TRUNCATE patients CASCADE');
      await resetDemo(config);
      expect(await count()).toBe(seeded);
      await client.end();
    } finally {
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.query(`DROP ROLE IF EXISTS ${name}_app`);
      await admin.query(`DROP ROLE IF EXISTS ${name}_priv`);
      await admin.end();
    }
  }, 60_000);
});
