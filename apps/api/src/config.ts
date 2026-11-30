import { z } from 'zod';

const url = z.url();
const blankToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optional = z.preprocess(blankToUndefined, z.string().optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    APP_VERSION: z.string().default('dev'),
    DEPLOYED_AT: z.string().default(new Date().toISOString()),
    DATABASE_URL: z.string(),
    PRIVILEGED_DATABASE_URL: z.string(),
    DATABASE_POOL_MAX: z.coerce.number().default(10),
    DATABASE_AUTH: z.enum(['password', 'managed_identity']).default('password'),
    REDIS_URL: z.string(),
    /** Keeps environments that share one Redis apart. */
    REDIS_KEY_PREFIX: z.string().default('vetos:'),
    FIELD_ENCRYPTION_KEY: z.string(),
    FILE_SIGNING_SECRET: z.string().min(16),
    OIDC_ISSUER: url,
    OIDC_AUDIENCE: z.string(),
    OIDC_CLAIM_NAMESPACE: z.string().default(''),
    API_PUBLIC_URL: url,
    WEB_URL: url,
    PORTAL_URL: url,
    STORAGE_PROVIDER: z.enum(['local', 'azure']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('.data/files'),
    AZURE_STORAGE_ACCOUNT: optional,
    EMAIL_PROVIDER: z.enum(['log', 'sendgrid']).default('log'),
    SENDGRID_API_KEY: optional,
    EMAIL_FROM: z.string().default('no-reply@vetos.local'),
    SMS_PROVIDER: z.enum(['log', 'twilio']).default('log'),
    TWILIO_ACCOUNT_SID: optional,
    TWILIO_AUTH_TOKEN: optional,
    TWILIO_FROM: optional,
    PAYMENTS_PROVIDER: z.enum(['fake', 'stripe']).default('fake'),
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,
    SCANNER_PROVIDER: z.enum(['signature', 'clamav']).default('signature'),
    CLAMAV_HOST: optional,
    CLAMAV_PORT: z.coerce.number().default(3310),
    CRM_PROVIDER: z.enum(['none', 'salesforce']).default('none'),
    SALESFORCE_INSTANCE_URL: optional,
    SALESFORCE_CLIENT_ID: optional,
    SALESFORCE_CLIENT_SECRET: optional,
    IDENTITY_PROVIDER: z.enum(['none', 'auth0']).default('none'),
    AUTH0_MANAGEMENT_CLIENT_ID: optional,
    AUTH0_MANAGEMENT_CLIENT_SECRET: optional,
    RUN_WORKER_IN_API: z.enum(['true', 'false']).default('true'),
  })
  .superRefine((c, ctx) => {
    const need = (when: boolean, keys: (keyof typeof c)[]) => {
      if (!when) return;
      for (const key of keys) {
        if (!c[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required for the chosen provider',
          });
      }
    };
    need(c.STORAGE_PROVIDER === 'azure', ['AZURE_STORAGE_ACCOUNT']);
    need(c.EMAIL_PROVIDER === 'sendgrid', ['SENDGRID_API_KEY']);
    need(c.SMS_PROVIDER === 'twilio', ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']);
    need(c.PAYMENTS_PROVIDER === 'stripe', ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
    need(c.SCANNER_PROVIDER === 'clamav', ['CLAMAV_HOST']);
    need(c.CRM_PROVIDER === 'salesforce', [
      'SALESFORCE_INSTANCE_URL',
      'SALESFORCE_CLIENT_ID',
      'SALESFORCE_CLIENT_SECRET',
    ]);
    need(c.IDENTITY_PROVIDER === 'auth0', [
      'AUTH0_MANAGEMENT_CLIENT_ID',
      'AUTH0_MANAGEMENT_CLIENT_SECRET',
    ]);
    if (c.NODE_ENV === 'production') {
      const unsafe: [keyof typeof c, string][] = [
        ['PAYMENTS_PROVIDER', 'fake'],
        ['STORAGE_PROVIDER', 'local'],
        ['SCANNER_PROVIDER', 'signature'],
        ['EMAIL_PROVIDER', 'log'],
        ['SMS_PROVIDER', 'log'],
      ];
      for (const [key, value] of unsafe) {
        if (c[key] === value)
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `"${value}" is a development adapter`,
          });
      }
      if (!c.OIDC_ISSUER.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['OIDC_ISSUER'],
          message: 'Must use https in production',
        });
      }
    }
  });

export type Config = z.infer<typeof schema>;

/** Fails at boot with every problem listed, instead of at 3am with one of them. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
