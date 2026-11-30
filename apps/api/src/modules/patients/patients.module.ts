import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PatientsRepository } from './patients.repository';
import { OwnersResolver, PatientsResolver } from './patients.resolver';
import { PatientsService } from './patients.service';

@Module({
  imports: [AuditModule],
  providers: [PatientsRepository, PatientsService, PatientsResolver, OwnersResolver],
  exports: [PatientsRepository, PatientsService],
})
export class PatientsModule {}
