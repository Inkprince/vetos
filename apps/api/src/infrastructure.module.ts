import { DefaultAzureCredential } from '@azure/identity';
import {
  type DynamicModule,
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { TokenVerifier } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { BullJobQueue } from '@vetos/jobs';
import { FieldCipher, JsonLogger } from '@vetos/utils/server';
import { Redis } from 'ioredis';
import {
  Auth0IdentityAdapter,
  SalesforceCrmAdapter,
  UnmanagedIdentityAdapter,
} from './adapters/directory';
import {
  LogEmailAdapter,
  LogSmsAdapter,
  SendGridEmailAdapter,
  TwilioSmsAdapter,
} from './adapters/messaging';
import { FakePaymentAdapter, StripePaymentAdapter } from './adapters/payments';
import { ClamAvScannerAdapter, SignatureScannerAdapter } from './adapters/scanner';
import { AzureBlobStorageAdapter, LocalStorageAdapter } from './adapters/storage';
import {
  CIPHER,
  CLOCK,
  CONFIG,
  CRM,
  DATABASE,
  EMAIL,
  IDENTITY,
  JOB_QUEUE,
  LOGGER,
  PAYMENTS,
  QUEUE_STATS,
  REDIS,
  SCANNER,
  SMS,
  STORAGE,
  TOKEN_VERIFIER,
} from './common/tokens';
import type { Config } from './config';

/** Config guarantees these are present for the chosen provider. */
const required = (value: string | undefined, name: string): string => {
  if (!value) throw new Error(`${name} is missing`);
  return value;
};

const postgresScope = 'https://ossrdbms-aad.database.windows.net/.default';

@Injectable()
class Shutdown implements OnApplicationShutdown {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(JOB_QUEUE) private readonly queue: { close?: () => Promise<void> },
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close?.();
    this.redis.disconnect();
    await this.db.close();
  }
}

/** The composition root: the one place that knows which adapter stands behind each port. */
@Global()
@Module({})
export class InfrastructureModule {
  static forRoot(config: Config, service: string): DynamicModule {
    const credential = new DefaultAzureCredential();
    const providers = [
      { provide: CONFIG, useValue: config },
      { provide: CLOCK, useValue: () => new Date() },
      { provide: LOGGER, useFactory: () => new JsonLogger({ service, level: config.LOG_LEVEL }) },
      { provide: CIPHER, useFactory: () => new FieldCipher(config.FIELD_ENCRYPTION_KEY) },
      {
        provide: DATABASE,
        useFactory: () =>
          new Database({
            appUrl: config.DATABASE_URL,
            privilegedUrl: config.PRIVILEGED_DATABASE_URL,
            max: config.DATABASE_POOL_MAX,
            ssl: config.NODE_ENV === 'production',
            ...(config.DATABASE_AUTH === 'managed_identity'
              ? { password: async () => (await credential.getToken(postgresScope)).token }
              : {}),
          }),
      },
      {
        provide: REDIS,
        useFactory: (logger: JsonLogger) => {
          const redis = new Redis(config.REDIS_URL, {
            keyPrefix: config.REDIS_KEY_PREFIX,
            maxRetriesPerRequest: 1,
            enableOfflineQueue: false,
            lazyConnect: false,
          });
          redis.on('error', (error) => logger.warn('redis.error', { error }));
          return redis;
        },
        inject: [LOGGER],
      },
      {
        provide: JOB_QUEUE,
        useFactory: () => new BullJobQueue({ url: config.REDIS_URL, maxRetriesPerRequest: null }),
      },
      {
        provide: QUEUE_STATS,
        useFactory: (queue: BullJobQueue) => () => queue.stats(),
        inject: [JOB_QUEUE],
      },
      {
        provide: TOKEN_VERIFIER,
        useFactory: () =>
          new TokenVerifier({
            issuer: config.OIDC_ISSUER,
            audience: config.OIDC_AUDIENCE,
            namespace: config.OIDC_CLAIM_NAMESPACE,
          }),
      },
      {
        provide: EMAIL,
        useFactory: (logger: JsonLogger) =>
          config.EMAIL_PROVIDER === 'sendgrid'
            ? new SendGridEmailAdapter(
                required(config.SENDGRID_API_KEY, 'SENDGRID_API_KEY'),
                config.EMAIL_FROM,
              )
            : new LogEmailAdapter(logger),
        inject: [LOGGER],
      },
      {
        provide: SMS,
        useFactory: (logger: JsonLogger) =>
          config.SMS_PROVIDER === 'twilio'
            ? new TwilioSmsAdapter(
                required(config.TWILIO_ACCOUNT_SID, 'TWILIO_ACCOUNT_SID'),
                required(config.TWILIO_AUTH_TOKEN, 'TWILIO_AUTH_TOKEN'),
                required(config.TWILIO_FROM, 'TWILIO_FROM'),
              )
            : new LogSmsAdapter(logger),
        inject: [LOGGER],
      },
      {
        provide: STORAGE,
        useFactory: () =>
          config.STORAGE_PROVIDER === 'azure'
            ? new AzureBlobStorageAdapter(
                required(config.AZURE_STORAGE_ACCOUNT, 'AZURE_STORAGE_ACCOUNT'),
                credential,
              )
            : new LocalStorageAdapter(
                config.STORAGE_LOCAL_DIR,
                config.API_PUBLIC_URL,
                config.FILE_SIGNING_SECRET,
              ),
      },
      {
        provide: SCANNER,
        useFactory: () =>
          config.SCANNER_PROVIDER === 'clamav'
            ? new ClamAvScannerAdapter(
                required(config.CLAMAV_HOST, 'CLAMAV_HOST'),
                config.CLAMAV_PORT,
              )
            : new SignatureScannerAdapter(),
      },
      {
        provide: PAYMENTS,
        useFactory: () =>
          config.PAYMENTS_PROVIDER === 'stripe'
            ? new StripePaymentAdapter(
                required(config.STRIPE_SECRET_KEY, 'STRIPE_SECRET_KEY'),
                required(config.STRIPE_WEBHOOK_SECRET, 'STRIPE_WEBHOOK_SECRET'),
              )
            : new FakePaymentAdapter(config.PORTAL_URL, config.FILE_SIGNING_SECRET),
      },
      {
        provide: CRM,
        useFactory: () =>
          config.CRM_PROVIDER === 'salesforce'
            ? new SalesforceCrmAdapter(
                required(config.SALESFORCE_INSTANCE_URL, 'SALESFORCE_INSTANCE_URL'),
                required(config.SALESFORCE_CLIENT_ID, 'SALESFORCE_CLIENT_ID'),
                required(config.SALESFORCE_CLIENT_SECRET, 'SALESFORCE_CLIENT_SECRET'),
              )
            : null,
      },
      {
        provide: IDENTITY,
        useFactory: () =>
          config.IDENTITY_PROVIDER === 'auth0'
            ? new Auth0IdentityAdapter(
                config.OIDC_ISSUER.replace(/\/$/, ''),
                required(config.AUTH0_MANAGEMENT_CLIENT_ID, 'AUTH0_MANAGEMENT_CLIENT_ID'),
                required(config.AUTH0_MANAGEMENT_CLIENT_SECRET, 'AUTH0_MANAGEMENT_CLIENT_SECRET'),
              )
            : new UnmanagedIdentityAdapter(),
      },
      Shutdown,
    ];
    return {
      module: InfrastructureModule,
      providers,
      exports: providers.filter((p) => typeof p === 'object').map((p) => p.provide),
    };
  }
}
