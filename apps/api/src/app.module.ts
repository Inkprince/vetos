import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import type { ApolloServerPlugin } from '@apollo/server';
import { AuthorisationGuard } from '@vetos/auth/nest';
import type { JsonLogger } from '@vetos/utils/server';
import { createErrorFormatter } from './common/errors';
import { ApiExceptionFilter } from './common/exception.filter';
import { JsonScalar } from './common/graphql';
import { operationLimits } from './common/limits';
import { LoaderFactory } from './common/loaders';
import { recordOperation } from './common/metrics';
import { CONFIG, LOGGER } from './common/tokens';
import type { Config } from './config';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuditModule } from './modules/audit/audit.module';
import { BillingModule } from './modules/billing/billing.module';
import { FilesModule } from './modules/files/files.module';
import { HealthModule } from './modules/health/health.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { MedicalModule } from './modules/medical/medical.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PatientsModule } from './modules/patients/patients.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PortalModule } from './modules/portal/portal.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { StaffModule } from './modules/staff/staff.module';
import { ContextMiddleware } from './modules/tenancy/context.middleware';
import { TenancyModule } from './modules/tenancy/tenancy.module';

const operationMetrics = (logger: JsonLogger): ApolloServerPlugin => ({
  async requestDidStart() {
    const started = performance.now();
    return {
      async willSendResponse({ operationName, errors }) {
        const duration = Math.round(performance.now() - started);
        const operation = operationName ?? 'anonymous';
        recordOperation(operation, duration, errors?.length ?? 0);
        logger.info('graphql.operation', { operation, duration, errors: errors?.length ?? 0 });
      },
    };
  },
});

@Module({
  imports: [PatientsModule, StaffModule, MedicalModule, BillingModule],
  providers: [LoaderFactory],
  exports: [LoaderFactory],
})
class LoadersModule {}

@Module({
  imports: [
    LoadersModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [LoadersModule],
      inject: [CONFIG, LOGGER, LoaderFactory],
      useFactory: (config: Config, logger: JsonLogger, loaders: LoaderFactory) => ({
        path: '/graphql',
        autoSchemaFile: true,
        sortSchema: true,
        playground: false,
        graphiql: false,
        introspection: config.NODE_ENV !== 'production',
        // The BFF sends application/json, which a cross-site form cannot; this rejects everything else.
        csrfPrevention: true,
        allowBatchedHttpRequests: false,
        includeStacktraceInErrorResponses: false,
        fieldResolverEnhancers: [],
        resolvers: { JSON: JsonScalar },
        buildSchemaOptions: { orphanedTypes: [] },
        validationRules: [operationLimits({ maxDepth: 10, maxFields: 400 })],
        plugins: [operationMetrics(logger)],
        formatError: createErrorFormatter(logger),
        context: ({ req }: { req: unknown }) => ({ req, loaders: loaders.create() }),
      }),
    }),
    TenancyModule,
    AuditModule,
    StaffModule,
    PatientsModule,
    MedicalModule,
    AppointmentsModule,
    BillingModule,
    NotificationsModule,
    MessagingModule,
    PortalModule,
    ReportingModule,
    JobsModule,
    HealthModule,
    FilesModule,
    PaymentsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthorisationGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ContextMiddleware).forRoutes('/graphql');
  }
}
