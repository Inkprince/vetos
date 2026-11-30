import { Controller, Get, HttpStatus, Inject, Module, Res } from '@nestjs/common';
import { Public } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import type { Config } from '../../config';
import { CONFIG, DATABASE, REDIS } from '../../common/tokens';

type Check = { status: 'up' | 'down'; latencyMs: number };

@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private async check(work: () => Promise<unknown>): Promise<Check> {
    const started = performance.now();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), 2_000);
    });
    try {
      await Promise.race([work(), timeout]);
      return { status: 'up', latencyMs: Math.round(performance.now() - started) };
    } catch {
      return { status: 'down', latencyMs: Math.round(performance.now() - started) };
    } finally {
      clearTimeout(timer);
    }
  }

  private get build() {
    return { version: this.config.APP_VERSION, deployedAt: this.config.DEPLOYED_AT };
  }

  /** Full status, for people and monitoring. A slow IdP degrades VetOS but does not stop it. */
  @Get()
  async health(@Res({ passthrough: true }) res: Response) {
    const [database, redis, identityProvider] = await Promise.all([
      this.check(() => this.db.ping()),
      this.check(() => this.redis.ping()),
      this.check(async () => {
        const r = await fetch(
          `${this.config.OIDC_ISSUER.replace(/\/$/, '')}/.well-known/openid-configuration`,
        );
        if (!r.ok) throw new Error(String(r.status));
      }),
    ]);
    const critical = database.status === 'up' && redis.status === 'up';
    res.status(critical ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    const overall = identityProvider.status === 'up' ? 'ok' : 'degraded';
    return {
      status: critical ? overall : 'down',
      ...this.build,
      checks: { database, redis, identityProvider },
    };
  }

  /** Used by the App Service probe: only what this instance needs to serve traffic. */
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const [database, redis] = await Promise.all([
      this.check(() => this.db.ping()),
      this.check(() => this.redis.ping()),
    ]);
    const ready = database.status === 'up' && redis.status === 'up';
    res.status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { ready, ...this.build };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
