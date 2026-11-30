import { Inject, Injectable } from '@nestjs/common';
import DataLoader from 'dataloader';
import { PatientsRepository } from '../modules/patients/patients.repository';
import { PatientsService } from '../modules/patients/patients.service';
import type { Owner, Patient } from '../modules/patients/patients.types';
import { StaffRepository } from '../modules/staff/staff.module';
import type { PersonSummary } from '../modules/staff/staff.types';
import { MedicalRepository, type RecordRow } from '../modules/medical/medical.repository';
import type {
  Attachment,
  LabResult,
  Treatment,
  Vaccination,
} from '../modules/medical/medical.types';
import { BillingRepository, type InvoiceRow } from '../modules/billing/billing.repository';
import type {
  InvoiceLineItem,
  Payment,
  PaymentPlanInstalment,
} from '../modules/billing/billing.types';

export interface Loaders {
  patient: DataLoader<string, Patient | null>;
  patientsByOwner: DataLoader<string, Patient[]>;
  owner: DataLoader<string, Owner | null>;
  person: DataLoader<string, PersonSummary | null>;
  recordByAppointment: DataLoader<string, RecordRow | null>;
  treatmentsByRecord: DataLoader<string, Treatment[]>;
  attachmentsByRecord: DataLoader<string, Attachment[]>;
  attachmentsByPatient: DataLoader<string, Attachment[]>;
  vaccinationsByPatient: DataLoader<string, Vaccination[]>;
  labResultsByPatient: DataLoader<string, LabResult[]>;
  linesByInvoice: DataLoader<string, InvoiceLineItem[]>;
  paymentsByInvoice: DataLoader<string, Payment[]>;
  planByInvoice: DataLoader<string, PaymentPlanInstalment[]>;
  invoiceByAppointment: DataLoader<string, InvoiceRow | null>;
}

/** Built fresh for every operation, so nothing loaded for one caller is ever served to another. */
@Injectable()
export class LoaderFactory {
  constructor(
    @Inject(PatientsRepository) private readonly patients: PatientsRepository,
    @Inject(PatientsService) private readonly patientsService: PatientsService,
    @Inject(StaffRepository) private readonly staff: StaffRepository,
    @Inject(MedicalRepository) private readonly medical: MedicalRepository,
    @Inject(BillingRepository) private readonly billing: BillingRepository,
  ) {}

  create(): Loaders {
    return {
      patient: new DataLoader((ids) => this.patients.byIdsIncludingDeleted(ids)),
      patientsByOwner: new DataLoader((ids) => this.patients.byOwners(ids)),
      owner: new DataLoader(async (ids) =>
        (await this.patients.ownersByIds(ids)).map((r) =>
          r ? this.patientsService.presentOwner(r) : null,
        ),
      ),
      person: new DataLoader((ids) => this.staff.people(ids)),
      recordByAppointment: new DataLoader((ids) => this.medical.recordsByAppointments(ids)),
      treatmentsByRecord: new DataLoader((ids) => this.medical.treatmentsByRecords(ids)),
      attachmentsByRecord: new DataLoader((ids) => this.medical.attachmentsByRecords(ids)),
      attachmentsByPatient: new DataLoader((ids) => this.medical.attachmentsByPatients(ids)),
      vaccinationsByPatient: new DataLoader((ids) => this.medical.vaccinationsByPatients(ids)),
      labResultsByPatient: new DataLoader((ids) => this.medical.labResultsByPatients(ids)),
      linesByInvoice: new DataLoader((ids) => this.billing.linesByInvoices(ids)),
      paymentsByInvoice: new DataLoader((ids) => this.billing.paymentsByInvoices(ids)),
      planByInvoice: new DataLoader((ids) => this.billing.planByInvoices(ids)),
      invoiceByAppointment: new DataLoader((ids) => this.billing.byAppointments(ids)),
    };
  }
}

export interface GraphQLContext {
  req: import('@vetos/auth/nest').AuthenticatedRequest;
  loaders: Loaders;
}
