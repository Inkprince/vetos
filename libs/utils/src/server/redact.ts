const SENSITIVE_KEY =
  /(email|phone|mobile|token|password|secret|authorization|cookie|address|notes|diagnosis|api_?key|card|body)/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const PHONE = /\+\d[\d\s-]{7,}\d/g;

/** Strips PII by key name and by shape, so an email inside an error message is caught as well. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[truncated]';
  if (typeof value === 'string') {
    return value.replace(JWT, '[token]').replace(EMAIL, '[email]').replace(PHONE, '[phone]');
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redact(value.message),
      stack: value.stack ? redact(value.stack) : undefined,
    };
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SENSITIVE_KEY.test(k) && v != null ? '[redacted]' : redact(v, depth + 1),
      ]),
    );
  }
  return value;
}
