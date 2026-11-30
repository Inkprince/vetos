import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PatientsModule } from '../patients/patients.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { BillingRepository } from './billing.repository';
import { BillingResolver } from './billing.resolver';
import { BillingService } from './billing.service';

@Module({
  imports: [AuditModule, PatientsModule, TenancyModule],
  providers: [BillingRepository, BillingService, BillingResolver],
  exports: [BillingRepository, BillingService],
})
export class BillingModule {}
