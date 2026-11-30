import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { AuthUser } from '@vetos/auth';
import { type AuthenticatedRequest, TokenVerifier } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { type JsonLogger, logContext } from '@vetos/utils/server';
import type { NextFunction, Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { RedisRateLimiter } from '../../common/rate-limit';
import { requestContext } from '../../common/request-context';
import { DATABASE, LOGGER, REDIS, TOKEN_VERIFIER } from '../../common/tokens';
import { IdentityService } from './identity.service';

const header = (req: Request, name: string): string | null => {
  const value = req.headers[name];
  return typeof value === 'string' && value ? value : null;
};

/** Authenticates the request, then runs the rest of it inside the caller's clinic. */
@Injectable()
export class ContextMiddleware implements NestMiddleware {
  private readonly limiter: RedisRateLimiter;

  constructor(
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(LOGGER) private readonly logger: JsonLogger,
    @Inject(REDIS) redis: Redis,
  ) {
    this.limiter = new RedisRateLimiter(redis, 600, 60_000);
  }

  async use(req: Request & AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const incoming = header(req, 'x-request-id');
    const requestId = incoming && /^[\w-]{6,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', requestId);

    const bearer = /^Bearer (.+)$/.exec(header(req, 'authorization') ?? '')?.[1];
    let user: AuthUser | null = null;
    if (bearer) {
      try {
        const verified = await this.verifier.verify(bearer);
        if (!verified.ok) req.authError = verified.reason;
        else {
          const outcome = await this.identity.resolve(
            verified.claims,
            header(req, 'user-agent') ?? 'Unknown device',
            header(req, 'x-vetos-clinic-id'),
          );
          if ('user' in outcome) user = outcome.user;
          else req.authError = outcome.error;
        }
      } catch (error) {
        next(error);
        return;
      }
    }
    if (user) req.user = user;

    if (!(await this.limiter.allow(user?.userId ?? req.ip ?? 'unknown'))) {
      res.status(429).json({
        errors: [
          {
            message: 'Too many requests. Try again in a minute.',
            extensions: { code: 'FORBIDDEN' },
          },
        ],
      });
      return;
    }

    const tenantId = user?.activeTenantId ?? null;
    const started = performance.now();
    logContext.run({ requestId, tenantId, userId: user?.userId ?? null }, () =>
      requestContext.run({ requestId, user }, () => {
        res.on('finish', () =>
          this.logger.info('http.request', {
            method: req.method,
            path: req.path,
            status: res.statusCode,
            duration: Math.round(performance.now() - started),
          }),
        );
        if (tenantId) void this.db.asTenant(tenantId, async () => next());
        else next();
      }),
    );
  }
}
