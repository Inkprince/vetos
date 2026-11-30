import { AsyncLocalStorage } from 'node:async_hooks';
import { redact } from './redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogContext {
  requestId?: string;
  tenantId?: string | null;
  userId?: string | null;
}

/** Correlation context. Set once per request or job; every log line below it inherits the fields. */
export const logContext = new AsyncLocalStorage<LogContext>();

export interface LoggerOptions {
  service: string;
  level?: LogLevel;
  write?: (line: string) => void;
}

export class JsonLogger {
  private readonly threshold: number;
  private readonly write: (line: string) => void;

  constructor(private readonly options: LoggerOptions) {
    this.threshold = ORDER[options.level ?? 'info'];
    this.write = options.write ?? ((line) => void process.stdout.write(`${line}\n`));
  }

  private emit(level: LogLevel, action: string, fields: Record<string, unknown>): void {
    if (ORDER[level] < this.threshold) return;
    const context = logContext.getStore() ?? {};
    this.write(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        service: this.options.service,
        requestId: context.requestId,
        tenantId: context.tenantId ?? undefined,
        userId: context.userId ?? undefined,
        action,
        ...(redact(fields) as Record<string, unknown>),
      }),
    );
  }

  debug = (action: string, fields: Record<string, unknown> = {}) =>
    this.emit('debug', action, fields);
  info = (action: string, fields: Record<string, unknown> = {}) =>
    this.emit('info', action, fields);
  warn = (action: string, fields: Record<string, unknown> = {}) =>
    this.emit('warn', action, fields);
  error = (action: string, fields: Record<string, unknown> = {}) =>
    this.emit('error', action, fields);
}
