import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { TokenVerifier } from '@vetos/auth/nest';
import type { Role } from '@vetos/auth';
import { type TestDatabase, TEST_KEY, createTestDatabase, ids } from '@vetos/db/testing';
import { RecordingJobQueue } from '@vetos/jobs';
import { JsonLogger } from '@vetos/utils/server';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import request from 'supertest';
import { CLOCK, JOB_QUEUE, LOGGER, QUEUE_STATS, TOKEN_VERIFIER } from '../src/common/tokens';
import { type Config, loadConfig } from '../src/config';
import { RootModule } from '../src/root.module';

export { ids };

const ISSUER = 'https://idp.test';
const AUDIENCE = 'api';

export interface Person {
  sub: string;
  role: Role;
  tenant_id: string | null;
  org_id: string | null;
  email?: string;
  name?: string;
  permissions?: string[];
  sid?: string;
}
const person = (
  id: string,
  role: Role,
  tenant: string | null,
  org: string | null = ids.org,
): Person => ({
  sub: `dev|${id}`,
  role,
  tenant_id: tenant,
  org_id: org,
});
export const people = {
  super: person('super', 'super_admin', null, null),
  michelle: person('michelle', 'group_admin', null),
  sarah: person('sarah', 'clinic_admin', ids.bondi),
  james: person('james', 'vet', ids.bondi),
  amara: person('amara', 'vet', ids.bondi),
  noah: person('noah', 'nurse', ids.bondi),
  grace: person('grace', 'receptionist', ids.bondi),
  david: person('david', 'pet_owner', ids.bondi),
  elena: person('elena', 'pet_owner', ids.bondi),
  olivia: person('olivia', 'clinic_admin', ids.freo),
  raj: person('raj', 'vet', ids.freo),
  zoe: person('zoe', 'pet_owner', ids.freo),
};

export interface GqlResult<T = any> {
  status: number;
  data: T;
  errors?: {
    message: string;
    extensions: { code: string; validationErrors?: { field: string; message: string }[] };
  }[];
  code?: string;
  fields: string[];
}

export interface Harness {
  t: TestDatabase;
  app: NestExpressApplication;
  config: Config;
  queue: RecordingJobQueue;
  logs: string[];
  clock: { now: Date | null };
  token(p: Person, o?: { expiresIn?: string }): Promise<string>;
  gql<T = any>(
    p: Person | null,
    query: string,
    variables?: object,
    headers?: Record<string, string>,
  ): Promise<GqlResult<T>>;
  http(): ReturnType<typeof request>;
  bondi<T extends object>(sql: string, params?: any[]): Promise<T[]>;
  countQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: string[] }>;
  close(): Promise<void>;
}

export async function createHarness(env: Record<string, string> = {}): Promise<Harness> {
  const t = await createTestDatabase();
  const dir = await mkdtemp(path.join(tmpdir(), 'vetos-files-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: t.appUrl,
    PRIVILEGED_DATABASE_URL: t.privilegedUrl,
    REDIS_URL: process.env['TEST_REDIS_URL'] ?? 'redis://localhost:6379',
    // Rate limits and cached reports of other suites and earlier runs must not leak in.
    REDIS_KEY_PREFIX: `test-${randomUUID()}:`,
    FIELD_ENCRYPTION_KEY: TEST_KEY,
    FILE_SIGNING_SECRET: 'test-file-signing-secret',
    OIDC_ISSUER: ISSUER,
    OIDC_AUDIENCE: AUDIENCE,
    API_PUBLIC_URL: 'http://api.test',
    WEB_URL: 'http://web.test',
    PORTAL_URL: 'http://portal.test',
    STORAGE_LOCAL_DIR: dir,
    ...env,
  });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' }],
  });
  const queue = new RecordingJobQueue();
  const logs: string[] = [];
  const clock: { now: Date | null } = { now: null };

  const moduleRef = await Test.createTestingModule({
    imports: [RootModule.forRoot(config, 'api-test')],
  })
    .overrideProvider(TOKEN_VERIFIER)
    .useValue(new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, namespace: '', keys }))
    .overrideProvider(JOB_QUEUE)
    .useValue(queue)
    .overrideProvider(QUEUE_STATS)
    .useValue(async () => [
      { queue: 'default', waiting: 1, active: 0, delayed: 2, failed: 3, completed: 4 },
    ])
    .overrideProvider(LOGGER)
    .useValue(new JsonLogger({ service: 'api-test', write: (l) => logs.push(l) }))
    .overrideProvider(CLOCK)
    .useValue(() => clock.now ?? new Date())
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    rawBody: true,
    logger: ['error'],
  });
  await app.init();
  const { DATABASE } = await import('../src/common/tokens');
  const db = app.get<import('@vetos/db').Database>(DATABASE);

  const token = (p: Person, o: { expiresIn?: string } = {}) =>
    new SignJWT({
      role: p.role,
      tenant_id: p.tenant_id,
      org_id: p.org_id,
      email: p.email,
      name: p.name,
      permissions: p.permissions ?? [],
      sid: p.sid ?? `sid-${p.sub}`,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setSubject(p.sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setJti(randomUUID())
      .setExpirationTime(o.expiresIn ?? '10m')
      .sign(privateKey);

  return {
    t,
    app,
    config,
    queue,
    logs,
    clock,
    token,
    async gql(p, query, variables = {}, headers = {}) {
      const req = request(app.getHttpServer()).post('/graphql').set(headers);
      if (p) req.set('authorization', `Bearer ${await token(p)}`);
      const res = await req.send({ query, variables });
      const error = res.body.errors?.[0];
      return {
        status: res.status,
        data: res.body.data,
        errors: res.body.errors,
        code: error?.extensions?.code,
        fields: (error?.extensions?.validationErrors ?? []).map((e: { field: string }) => e.field),
      };
    },
    http: () => request(app.getHttpServer()),
    bondi: (sql, params = []) => t.db.asTenant(ids.bondi, () => t.db.query(sql, params)),
    async countQueries(fn) {
      const queries: string[] = [];
      db.onQuery = (e) => queries.push(e.sql);
      try {
        return { result: await fn(), queries };
      } finally {
        db.onQuery = undefined;
      }
    },
    async close() {
      await app.close();
      await t.drop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
