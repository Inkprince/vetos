import type { Redis } from 'ioredis';

/** Shared fixed-window limiter. Fails open: a Redis outage must not take the clinic offline. */
export class RedisRateLimiter {
  constructor(
    private readonly redis: Pick<Redis, 'incr' | 'pexpire'>,
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  async allow(key: string): Promise<boolean> {
    const bucket = `rl:${key}:${Math.floor(Date.now() / this.windowMs)}`;
    try {
      const count = await this.redis.incr(bucket);
      if (count === 1) await this.redis.pexpire(bucket, this.windowMs * 2);
      return count <= this.limit;
    } catch {
      return true;
    }
  }
}

/** Read-through cache for expensive reports. Any Redis failure falls back to computing. */
export async function cached<T>(
  redis: Pick<Redis, 'get' | 'set'>,
  key: string,
  ttlSeconds: number,
  compute: () => Promise<T>,
): Promise<T> {
  try {
    const hit = await redis.get(key);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    return compute();
  }
  const value = await compute();
  await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds).catch(() => undefined);
  return value;
}
