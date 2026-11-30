import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { loadConfig } from './config';
import { RootModule } from './root.module';

/** Writes libs/graphql-schema/schema.graphql from the code. Needs no database, Redis or IdP. */
const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://schema@localhost/schema',
  PRIVILEGED_DATABASE_URL: 'postgres://schema@localhost/schema',
  REDIS_URL: 'redis://localhost:1',
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  FILE_SIGNING_SECRET: 'schema-generation',
  OIDC_ISSUER: 'http://localhost',
  OIDC_AUDIENCE: 'schema',
  API_PUBLIC_URL: 'http://localhost',
  WEB_URL: 'http://localhost',
  PORTAL_URL: 'http://localhost',
  LOG_LEVEL: 'error',
});
const { JOB_QUEUE, REDIS } = await import('./common/tokens');
const moduleRef = await Test.createTestingModule({
  imports: [RootModule.forRoot(config, 'schema')],
})
  .overrideProvider(REDIS)
  .useValue({ disconnect: () => undefined })
  .overrideProvider(JOB_QUEUE)
  .useValue({ enqueue: () => Promise.resolve() })
  .compile();
const app = moduleRef.createNestApplication({ logger: ['error'] });
await app.init();
const { schema } = app.get(GraphQLSchemaHost);
const header = '# Generated from the NestJS resolvers by `nx run api:schema`. Do not edit.\n\n';
await writeFile('libs/graphql-schema/schema.graphql', `${header}${printSchema(schema)}\n`);
await app.close();
process.exit(0);
