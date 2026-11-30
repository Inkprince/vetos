import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ContextMiddleware } from './context.middleware';
import { IdentityService } from './identity.service';
import { TenancyRepository } from './tenancy.repository';
import { TenancyResolver } from './tenancy.resolver';
import { TenancyService } from './tenancy.service';

@Module({
  imports: [AuditModule],
  providers: [
    TenancyRepository,
    IdentityService,
    TenancyService,
    TenancyResolver,
    ContextMiddleware,
  ],
  exports: [TenancyService, IdentityService, ContextMiddleware],
})
export class TenancyModule {}
