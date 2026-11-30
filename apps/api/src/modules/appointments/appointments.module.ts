import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { MedicalModule } from '../medical/medical.module';
import { PatientsModule } from '../patients/patients.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { AppointmentsRepository } from './appointments.repository';
import { AppointmentsResolver, WalkInResolver } from './appointments.resolver';
import { AppointmentsService } from './appointments.service';

@Module({
  imports: [AuditModule, PatientsModule, MedicalModule, BillingModule, TenancyModule],
  providers: [AppointmentsRepository, AppointmentsService, AppointmentsResolver, WalkInResolver],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
