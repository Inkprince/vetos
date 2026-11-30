import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { LOGGER } from './common/tokens';
import { loadConfig } from './config';
import { RootModule } from './root.module';
import { startTelemetry } from './telemetry';
import { startJobRuntime } from './worker-runtime';

const stopTelemetry = await startTelemetry('vetos-api');
const config = loadConfig();
const app = await NestFactory.create<NestExpressApplication>(
  RootModule.forRoot(config, 'vetos-api'),
  {
    rawBody: true,
    bufferLogs: false,
    logger: ['error', 'warn'],
  },
);
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
// Browsers reach the API only to upload and download signed files; GraphQL goes through the BFFs.
app.enableCors({
  origin: [config.WEB_URL, config.PORTAL_URL],
  methods: ['GET', 'PUT', 'POST'],
  credentials: false,
});

const logger = app.get<import('@vetos/utils/server').JsonLogger>(LOGGER);
const workers = config.RUN_WORKER_IN_API === 'true' ? await startJobRuntime(app) : null;
await app.listen(config.PORT);
logger.info('api.started', {
  port: config.PORT,
  version: config.APP_VERSION,
  worker: workers !== null,
});

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void (async () => {
      logger.info('api.stopping', { signal });
      await workers?.close(30_000);
      await app.close();
      await stopTelemetry();
      process.exit(0);
    })();
  });
}
