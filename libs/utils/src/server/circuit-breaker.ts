export class CircuitOpenError extends Error {
  constructor(name: string) {
    super(`Circuit "${name}" is open`);
    this.name = 'CircuitOpenError';
  }
}

export interface CircuitOptions {
  name: string;
  failureThreshold?: number;
  resetMs?: number;
  now?: () => number;
}

/** Opens after N consecutive failures; after `resetMs`, exactly one probe call is let through. */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private probing = false;
  private readonly threshold: number;
  private readonly resetMs: number;
  private readonly now: () => number;

  constructor(private readonly options: CircuitOptions) {
    this.threshold = options.failureThreshold ?? 5;
    this.resetMs = options.resetMs ?? 60_000;
    this.now = options.now ?? Date.now;
  }

  get state(): 'closed' | 'open' | 'half_open' {
    if (this.openedAt === null) return 'closed';
    return this.now() - this.openedAt >= this.resetMs ? 'half_open' : 'open';
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.state;
    if (state === 'open' || (state === 'half_open' && this.probing)) {
      throw new CircuitOpenError(this.options.name);
    }
    if (state === 'half_open') this.probing = true;
    try {
      const result = await fn();
      this.failures = 0;
      this.openedAt = null;
      return result;
    } catch (error) {
      this.failures += 1;
      if (state === 'half_open' || this.failures >= this.threshold) this.openedAt = this.now();
      throw error;
    } finally {
      if (state === 'half_open') this.probing = false;
    }
  }
}
