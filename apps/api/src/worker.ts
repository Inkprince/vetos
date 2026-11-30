import 'reflect-metadata';
import { createServer } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { DATABASE, LOGGER } from './common/tokens';
import { loadConfig } from './config';
import { RootModule } from './root.module';
import { startTelemetry } from './telemetry';
import { startJobRuntime } from './worker-runtime';

const stopTelemetry = await startTelemetry('vetos-worker');
const config = loadConfig();
const app = await NestFactory.createApplicationContext(RootModule.forRoot(config, 'vetos-worker'), {
  logger: ['error', 'warn'],
});
const logger = app.get<import('@vetos/utils/server').JsonLogger>(LOGGER);
const db = app.get<import('@vetos/db').Database>(DATABASE);
const workers = await startJobRuntime(app);

// App Service probes every container, including ones without an API.
const probe = createServer((_req, res) => {
  db.ping().then(
    () => res.writeHead(200).end('ok'),
    () => res.writeHead(503).end('down'),
  );
}).listen(config.PORT);
logger.info('worker.started', { version: config.APP_VERSION });

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void (async () => {
      logger.info('worker.stopping', { signal });
      probe.close();
      await workers.close(30_000);
      await app.close();
      await stopTelemetry();
      process.exit(0);
    })();
  });
}
