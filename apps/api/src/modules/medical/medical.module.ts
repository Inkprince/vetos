import { Module } from '@nestjs/common';
import { AppointmentsRepository } from '../appointments/appointments.repository';
import { AuditModule } from '../audit/audit.module';
import { PatientsModule } from '../patients/patients.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { MedicalRepository } from './medical.repository';
import { AttachmentResolver, MedicalResolver, VaccinationDueResolver } from './medical.resolver';
import { MedicalService } from './medical.service';

@Module({
  imports: [AuditModule, PatientsModule, TenancyModule],
  providers: [
    AppointmentsRepository,
    MedicalRepository,
    MedicalService,
    MedicalResolver,
    AttachmentResolver,
    VaccinationDueResolver,
  ],
  exports: [MedicalRepository, MedicalService],
})
export class MedicalModule {}
