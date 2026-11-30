import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '@vetos/auth';
import { Database } from '@vetos/db';
import type { JobQueuePort, StoragePort } from '@vetos/jobs';
import { AppError, type Connection, type PageArgs, addDays, localDate } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import type {
  CreateMedicalRecordInput,
  LabResultInput,
  TreatmentInput,
  TreatmentTemplateInput,
  UploadInput,
  VaccinationInput,
} from '@vetos/validators';
import { CIPHER, DATABASE, JOB_QUEUE, STORAGE } from '../../common/tokens';
import { AppointmentsRepository } from '../appointments/appointments.repository';
import { AuditService } from '../audit/audit.module';
import { PatientsRepository } from '../patients/patients.repository';
import { TenancyService } from '../tenancy/tenancy.service';
import { MedicalRepository, type RecordRow } from './medical.repository';
import type {
  Attachment,
  LabResult,
  MedicalRecord,
  Treatment,
  UploadTicket,
  Vaccination,
} from './medical.types';

@Injectable()
export class MedicalService {
  constructor(
    @Inject(MedicalRepository) private readonly repository: MedicalRepository,
    @Inject(PatientsRepository) private readonly patients: PatientsRepository,
    @Inject(AppointmentsRepository) private readonly appointments: AppointmentsRepository,
    @Inject(TenancyService) private readonly tenancy: TenancyService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
    @Inject(STORAGE) private readonly storage: StoragePort,
  ) {}

  present(row: RecordRow): MedicalRecord {
    return {
      id: row.id,
      appointmentId: row.appointmentId,
      patientId: row.patientId,
      vetId: row.vetId,
      kind: row.kind,
      notes: this.cipher.decrypt(row.notesEnc),
      diagnosis: this.cipher.decryptNullable(row.diagnosisEnc),
      visitSummary: this.cipher.decryptNullable(row.summaryEnc),
      createdAt: row.createdAt,
    };
  }

  async history(patientId: string, page: PageArgs): Promise<Connection<MedicalRecord>> {
    return this.db.transaction(async () => {
      await this.patients.find(patientId);
      const connection = await this.repository.history(patientId, page);
      await this.audit.record('view', 'medical_history', patientId);
      return {
        ...connection,
        edges: connection.edges.map((e) => ({ ...e, node: this.present(e.node) })),
      };
    });
  }

  async timeline(patientId: string) {
    await this.patients.find(patientId);
    return this.repository.timeline(patientId);
  }

  async createRecord(user: AuthUser, input: CreateMedicalRecordInput): Promise<MedicalRecord> {
    const settings = await this.tenancy.settings();
    if (settings.mandatoryDiagnosis && input.kind !== 'note' && !input.diagnosis) {
      throw AppError.validation('Your group requires a diagnosis for every visit.', 'diagnosis');
    }
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      if (
        settings.mandatoryConsentForm &&
        input.kind === 'surgery' &&
        !(await this.repository.hasConsent(input.patientId))
      ) {
        throw AppError.validation(
          'Upload a signed consent form from the last 30 days before recording surgery.',
          'kind',
        );
      }
      if (input.appointmentId) {
        const appointment = await this.appointments.find(input.appointmentId);
        if (appointment.patientId !== input.patientId) {
          throw AppError.validation(
            'This appointment is for a different patient.',
            'appointmentId',
          );
        }
        if (appointment.status === 'cancelled' || appointment.status === 'no_show') {
          throw AppError.validation('This appointment did not take place.', 'appointmentId');
        }
      }
      const row = await this.repository.insertRecord({
        appointmentId: input.appointmentId ?? null,
        patientId: input.patientId,
        vetId: user.userId,
        kind: input.kind,
        notesEnc: this.cipher.encrypt(input.notes),
        diagnosisEnc: this.cipher.encryptNullable(input.diagnosis),
        summaryEnc: this.cipher.encryptNullable(input.visitSummary),
      });
      for (const treatment of input.treatments)
        await this.repository.insertTreatment(row.id, treatment);
      if (input.weightKg) await this.patients.setWeight(input.patientId, input.weightKg);
      await this.audit.record('create', 'medical_record', row.id, {
        patientId: input.patientId,
        treatments: input.treatments.length,
      });
      return this.present(row);
    });
  }

  async addTreatment(recordId: string, input: TreatmentInput): Promise<Treatment> {
    return this.db.transaction(async () => {
      await this.repository.record(recordId);
      if (await this.repository.isBilled(recordId)) {
        throw AppError.validation(
          'This visit has been invoiced. Void the invoice before adding a treatment.',
        );
      }
      const treatment = await this.repository.insertTreatment(recordId, input);
      await this.audit.record('create', 'treatment', treatment.id, { recordId });
      return treatment;
    });
  }

  async addLabResult(input: LabResultInput): Promise<LabResult> {
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      const result = await this.repository.insertLab(input);
      await this.audit.record('create', 'lab_result', result.id, { patientId: input.patientId });
      return result;
    });
  }

  async addVaccination(user: AuthUser, input: VaccinationInput): Promise<Vaccination> {
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      const v = await this.repository.insertVaccination(input, user.userId);
      await this.audit.record('create', 'vaccination', v.id, { patientId: input.patientId });
      return v;
    });
  }

  async vaccinationsDue(withinDays: number) {
    const { timezone } = await this.tenancy.current();
    const today = localDate(new Date(), timezone);
    return this.repository.vaccinationsDue(
      addDays(today, -60),
      addDays(today, Math.min(Math.max(withinDays, 1), 180)),
    );
  }

  async requestUpload(user: AuthUser, input: UploadInput): Promise<UploadTicket> {
    return this.db.transaction(async () => {
      await this.patients.find(input.patientId);
      // Keys are random: the original name is metadata and never part of a path.
      const key = `${this.db.tenantId}/${input.patientId}/${randomUUID()}`;
      const attachment = await this.repository.insertAttachment(input, key, user.userId);
      await this.audit.record('create', 'attachment', attachment.id, { category: input.category });
      return { attachment, uploadUrl: await this.storage.signUpload(key, input.fileType) };
    });
  }

  async completeUpload(id: string): Promise<Attachment> {
    const attachment = await this.repository.attachment(id);
    if (attachment.status !== 'pending') return attachment;
    if (!(await this.storage.exists('quarantine', attachment.fileUrl))) {
      throw AppError.validation('The file has not finished uploading.');
    }
    return this.db.transaction(async () => {
      const scanning = await this.repository.startScan(id);
      const { tenantId } = this.db;
      await this.db.afterCommit(() =>
        this.queue.enqueue(
          'attachment.process',
          { tenantId, attachmentId: id },
          { jobId: `attachment-${id}` },
        ),
      );
      return scanning ?? attachment;
    });
  }

  attachment(id: string): Promise<Attachment> {
    return this.repository.attachment(id);
  }

  async deleteAttachment(id: string): Promise<boolean> {
    await this.db.transaction(async () => {
      await this.repository.deleteAttachment(id);
      await this.audit.record('delete', 'attachment', id);
    });
    return true;
  }

  downloadUrl(a: Attachment): Promise<string | null> {
    return a.status === 'ready'
      ? this.storage.signDownload(a.fileUrl, a.fileName, a.fileType)
      : Promise.resolve(null);
  }

  templates() {
    return this.repository.templates();
  }

  async saveTemplate(id: string | null, input: TreatmentTemplateInput) {
    return this.db.transaction(async () => {
      const template = id
        ? await this.repository.updateTemplate(id, input)
        : await this.repository.insertTemplate(input);
      await this.audit.record(id ? 'update' : 'create', 'treatment_template', template.id);
      return template;
    });
  }

  async deleteTemplate(id: string): Promise<boolean> {
    await this.db.transaction(async () => {
      await this.repository.deleteTemplate(id);
      await this.audit.record('delete', 'treatment_template', id);
    });
    return true;
  }
}
