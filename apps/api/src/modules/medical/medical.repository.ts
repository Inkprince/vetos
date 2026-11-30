import { Injectable } from '@nestjs/common';
import type { PageArgs } from '@vetos/utils';
import type {
  LabResultInput,
  TreatmentInput,
  TreatmentTemplateInput,
  UploadInput,
  VaccinationInput,
} from '@vetos/validators';
import { Repository } from '../../common/repository';
import type {
  Attachment,
  LabResult,
  TimelineEntry,
  Treatment,
  TreatmentTemplate,
  Vaccination,
  VaccinationDue,
} from './medical.types';

export interface RecordRow {
  id: string;
  appointmentId: string | null;
  patientId: string;
  vetId: string;
  kind: string;
  notesEnc: string;
  diagnosisEnc: string | null;
  summaryEnc: string | null;
  createdAt: Date;
}

const RECORD =
  'r.id, r.appointment_id, r.patient_id, r.vet_id, r.kind, r.notes_enc, r.diagnosis_enc, r.summary_enc, r.created_at';
const TREATMENT = 'id, record_id, name, dosage, instructions, quantity, cost_cents';
const LAB = 'id, patient_id, test_name, result_value, unit, reference_range, flag, collected_on';
const VACCINATION = `v.id, v.patient_id, v.vaccine, v.batch_number, v.administered_on, v.due_on,
  EXISTS (SELECT 1 FROM vaccinations n WHERE n.patient_id = v.patient_id AND n.vaccine = v.vaccine
    AND n.administered_on > v.administered_on AND n.deleted_at IS NULL) AS superseded`;
const ATTACHMENT =
  'id, patient_id, record_id, category, file_name, file_type, size_bytes, status, created_at, file_url';
const TEMPLATE = 'id, tenant_id, name, notes, diagnosis, treatments';

@Injectable()
export class MedicalRepository extends Repository {
  history(patientId: string, page: PageArgs) {
    return this.page<RecordRow>(
      {
        select: RECORD,
        from: 'medical_records r',
        where: ['r.patient_id = $1', 'r.deleted_at IS NULL'],
        params: [patientId],
        sort: { expression: 'r.created_at', cast: 'timestamptz', direction: 'DESC' },
        idColumn: 'r.id',
      },
      page,
    );
  }

  record(id: string): Promise<RecordRow> {
    return this.required(
      'Medical record',
      `SELECT ${RECORD} FROM medical_records r WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [id],
    );
  }

  recordsByAppointments(ids: readonly string[]): Promise<(RecordRow | null)[]> {
    return this.groupedBy<RecordRow>(
      ids,
      `SELECT ${RECORD} FROM medical_records r WHERE r.appointment_id = ANY($1::uuid[]) AND r.deleted_at IS NULL`,
      'appointmentId',
    ).then((groups) => groups.map((g) => g[0] ?? null));
  }

  insertRecord(r: {
    appointmentId: string | null;
    patientId: string;
    vetId: string;
    kind: string;
    notesEnc: string;
    diagnosisEnc: string | null;
    summaryEnc: string | null;
  }): Promise<RecordRow> {
    return this.first(
      `INSERT INTO medical_records AS r (tenant_id, appointment_id, patient_id, vet_id, kind, notes_enc, diagnosis_enc, summary_enc)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${RECORD}`,
      [
        this.db.tenantId,
        r.appointmentId,
        r.patientId,
        r.vetId,
        r.kind,
        r.notesEnc,
        r.diagnosisEnc,
        r.summaryEnc,
      ],
    );
  }

  insertTreatment(recordId: string, t: TreatmentInput): Promise<Treatment> {
    return this.first(
      `INSERT INTO treatments (tenant_id, record_id, name, dosage, instructions, quantity, cost_cents, service_item_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${TREATMENT}`,
      [
        this.db.tenantId,
        recordId,
        t.name,
        t.dosage,
        t.instructions,
        t.quantity,
        t.costCents,
        t.serviceItemId ?? null,
      ],
    );
  }

  treatmentsByRecords(ids: readonly string[]) {
    return this.groupedBy<Treatment>(
      ids,
      `SELECT ${TREATMENT} FROM treatments WHERE record_id = ANY($1::uuid[]) ORDER BY created_at, id`,
      'recordId',
    );
  }

  isBilled(recordId: string) {
    return this.one(
      `SELECT 1 FROM medical_records r JOIN invoices i ON i.appointment_id = r.appointment_id AND i.status <> 'void'
       WHERE r.id = $1`,
      [recordId],
    );
  }

  insertLab(i: LabResultInput): Promise<LabResult> {
    return this.first(
      `INSERT INTO lab_results (tenant_id, patient_id, record_id, test_name, result_value, unit, reference_range, flag, collected_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${LAB}`,
      [
        this.db.tenantId,
        i.patientId,
        i.recordId ?? null,
        i.testName,
        i.resultValue,
        i.unit,
        i.referenceRange,
        i.flag,
        i.collectedOn,
      ],
    );
  }

  labResultsByPatients(ids: readonly string[]) {
    return this.groupedBy<LabResult>(
      ids,
      `SELECT ${LAB} FROM lab_results WHERE patient_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY collected_on DESC, id`,
      'patientId',
    );
  }

  insertVaccination(i: VaccinationInput, userId: string): Promise<Vaccination> {
    return this.first(
      `INSERT INTO vaccinations AS v (tenant_id, patient_id, vaccine, batch_number, administered_on, due_on, administered_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING v.id, v.patient_id, v.vaccine, v.batch_number, v.administered_on, v.due_on, false AS superseded`,
      [
        this.db.tenantId,
        i.patientId,
        i.vaccine,
        i.batchNumber,
        i.administeredOn,
        i.dueOn ?? null,
        userId,
      ],
    );
  }

  vaccinationsByPatients(ids: readonly string[]) {
    return this.groupedBy<Vaccination>(
      ids,
      `SELECT ${VACCINATION} FROM vaccinations v
       WHERE v.patient_id = ANY($1::uuid[]) AND v.deleted_at IS NULL ORDER BY v.administered_on DESC, v.id`,
      'patientId',
    );
  }

  vaccinationsDue(from: string, to: string): Promise<VaccinationDue[]> {
    return this.many(
      `SELECT v.id, v.patient_id, v.vaccine, v.due_on FROM vaccinations v
       JOIN patients p ON p.id = v.patient_id AND p.deleted_at IS NULL
       WHERE v.deleted_at IS NULL AND v.due_on BETWEEN $1 AND $2
         AND NOT EXISTS (SELECT 1 FROM vaccinations n WHERE n.patient_id = v.patient_id AND n.vaccine = v.vaccine
           AND n.administered_on > v.administered_on AND n.deleted_at IS NULL)
       ORDER BY v.due_on LIMIT 200`,
      [from, to],
    );
  }

  insertAttachment(i: UploadInput, key: string, userId: string): Promise<Attachment> {
    return this.first(
      `INSERT INTO attachments (tenant_id, patient_id, record_id, category, file_name, file_url, file_type, size_bytes, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${ATTACHMENT}`,
      [
        this.db.tenantId,
        i.patientId,
        i.recordId ?? null,
        i.category,
        i.fileName,
        key,
        i.fileType,
        i.sizeBytes,
        userId,
      ],
    );
  }

  attachment(id: string): Promise<Attachment> {
    return this.required(
      'File',
      `SELECT ${ATTACHMENT} FROM attachments WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
  }

  hasConsent(patientId: string) {
    return this.one(
      `SELECT 1 FROM attachments WHERE patient_id = $1 AND category = 'consent' AND status = 'ready'
         AND deleted_at IS NULL AND created_at > now() - interval '30 days' LIMIT 1`,
      [patientId],
    );
  }

  startScan(id: string): Promise<Attachment | null> {
    return this.one(
      `UPDATE attachments SET status = 'scanning' WHERE id = $1 AND status = 'pending' RETURNING ${ATTACHMENT}`,
      [id],
    );
  }

  async deleteAttachment(id: string): Promise<void> {
    await this.required(
      'File',
      'UPDATE attachments SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING id',
      [id],
    );
  }

  attachmentsByRecords(ids: readonly string[]) {
    return this.groupedBy<Attachment>(
      ids,
      `SELECT ${ATTACHMENT} FROM attachments WHERE record_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY created_at DESC`,
      'recordId',
    );
  }

  attachmentsByPatients(ids: readonly string[]) {
    return this.groupedBy<Attachment>(
      ids,
      `SELECT ${ATTACHMENT} FROM attachments WHERE patient_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY created_at DESC`,
      'patientId',
    );
  }

  /** Titles here are never encrypted fields; clinical text is only read through a record. */
  timeline(patientId: string): Promise<TimelineEntry[]> {
    return this.many(
      `SELECT * FROM (
         SELECT r.id, 'visit' AS kind, initcap(replace(r.kind, '_', ' ')) AS title, u.full_name AS detail, r.created_at::date AS occurred_on
           FROM medical_records r JOIN users u ON u.id = r.vet_id WHERE r.patient_id = $1 AND r.deleted_at IS NULL
         UNION ALL
         SELECT t.id, 'treatment', t.name, concat_ws(', ', t.dosage, t.instructions), t.created_at::date
           FROM treatments t JOIN medical_records r ON r.id = t.record_id AND r.tenant_id = t.tenant_id
           WHERE r.patient_id = $1 AND r.deleted_at IS NULL
         UNION ALL
         SELECT id, 'vaccination', vaccine, batch_number, administered_on FROM vaccinations WHERE patient_id = $1 AND deleted_at IS NULL
         UNION ALL
         SELECT id, 'lab_result', test_name, concat_ws(' ', result_value, unit, '(' || flag || ')'), collected_on
           FROM lab_results WHERE patient_id = $1 AND deleted_at IS NULL
         UNION ALL
         SELECT id, 'attachment', file_name, category, created_at::date FROM attachments
           WHERE patient_id = $1 AND deleted_at IS NULL AND status = 'ready'
       ) e ORDER BY occurred_on DESC, kind, id LIMIT 300`,
      [patientId],
    );
  }

  templates(): Promise<TreatmentTemplate[]> {
    return this.many(
      `SELECT ${TEMPLATE} FROM treatment_templates WHERE deleted_at IS NULL ORDER BY name`,
    );
  }

  insertTemplate(i: TreatmentTemplateInput): Promise<TreatmentTemplate> {
    return this.first(
      `INSERT INTO treatment_templates (org_id, tenant_id, name, notes, diagnosis, treatments)
       SELECT t.org_id, t.id, $2, $3, $4, $5 FROM tenants t WHERE t.id = $1 RETURNING ${TEMPLATE}`,
      [this.db.tenantId, i.name, i.notes, i.diagnosis, JSON.stringify(i.treatments)],
    );
  }

  updateTemplate(id: string, i: TreatmentTemplateInput): Promise<TreatmentTemplate> {
    return this.required(
      'Template',
      `UPDATE treatment_templates SET name = $2, notes = $3, diagnosis = $4, treatments = $5
       WHERE id = $1 AND tenant_id = $6 AND deleted_at IS NULL RETURNING ${TEMPLATE}`,
      [id, i.name, i.notes, i.diagnosis, JSON.stringify(i.treatments), this.db.tenantId],
    );
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.required(
      'Template',
      'UPDATE treatment_templates SET deleted_at = now() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL RETURNING id',
      [id, this.db.tenantId],
    );
  }
}
