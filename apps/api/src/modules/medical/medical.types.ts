import { Field, Float, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { ConnectionOf, JsonScalar, visibleTo } from '../../common/graphql';

@ObjectType()
export class Treatment {
  @Field(() => ID) id: string;
  recordId: string;
  @Field(() => String) name: string;
  @Field(() => String, { nullable: true }) dosage: string | null;
  @Field(() => String, { nullable: true }) instructions: string | null;
  @Field(() => Float) quantity: number;
  @Field(() => Int, { nullable: true, middleware: [visibleTo('billing:read', 'billing:write')] })
  costCents: number | null;
}

@ObjectType()
export class MedicalRecord {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) appointmentId: string | null;
  patientId: string;
  vetId: string;
  @Field(() => String) kind: string;
  @Field(() => String, { nullable: true, middleware: [visibleTo('records:read')] }) notes:
    string | null;
  @Field(() => String, { nullable: true, middleware: [visibleTo('records:read')] }) diagnosis:
    string | null;
  @Field(() => String, { nullable: true, middleware: [visibleTo('records:read', 'portal:access')] })
  visitSummary: string | null;
  @Field(() => Date) createdAt: Date;
}

@ObjectType()
export class MedicalRecordConnection extends ConnectionOf(MedicalRecord, 'MedicalRecord') {}

@ObjectType()
export class LabResult {
  @Field(() => ID) id: string;
  patientId: string;
  @Field(() => String) testName: string;
  @Field(() => String) resultValue: string;
  @Field(() => String, { nullable: true }) unit: string | null;
  @Field(() => String, { nullable: true }) referenceRange: string | null;
  @Field(() => String) flag: string;
  @Field(() => String) collectedOn: string;
}

@ObjectType()
export class Vaccination {
  @Field(() => ID) id: string;
  patientId: string;
  @Field(() => String) vaccine: string;
  @Field(() => String, { nullable: true }) batchNumber: string | null;
  @Field(() => String) administeredOn: string;
  @Field(() => String, { nullable: true }) dueOn: string | null;
  @Field(() => Boolean, { description: 'A later dose of the same vaccine exists' })
  superseded: boolean;
}

@ObjectType()
export class VaccinationDue {
  @Field(() => ID) id: string;
  patientId: string;
  @Field(() => String) vaccine: string;
  @Field(() => String) dueOn: string;
}

@ObjectType()
export class Attachment {
  @Field(() => ID) id: string;
  patientId: string;
  recordId: string | null;
  @Field(() => String) category: string;
  @Field(() => String) fileName: string;
  @Field(() => String) fileType: string;
  @Field(() => Int) sizeBytes: number;
  @Field(() => String) status: string;
  @Field(() => Date) createdAt: Date;
  fileUrl: string;
}

@ObjectType()
export class UploadTicket {
  @Field(() => Attachment) attachment: Attachment;
  @Field(() => String, { description: 'PUT the file here within ten minutes' }) uploadUrl: string;
}

@ObjectType({ description: 'One entry of the medical history timeline' })
export class TimelineEntry {
  @Field(() => ID) id: string;
  @Field(() => String, { description: 'visit, treatment, vaccination, lab_result or attachment' })
  kind: string;
  @Field(() => String) title: string;
  @Field(() => String, { nullable: true }) detail: string | null;
  @Field(() => String) occurredOn: string;
}

@ObjectType()
export class TreatmentTemplate {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true, description: 'Null for templates shared by the group' })
  tenantId: string | null;
  @Field(() => String) name: string;
  @Field(() => String, { nullable: true }) notes: string | null;
  @Field(() => String, { nullable: true }) diagnosis: string | null;
  @Field(() => JsonScalar) treatments: unknown;
}

@InputType('TreatmentInput')
export class TreatmentInputType {
  @Field(() => String) name: string;
  @Field(() => String, { nullable: true }) dosage?: string | null;
  @Field(() => String, { nullable: true }) instructions?: string | null;
  @Field(() => Float, { nullable: true }) quantity?: number;
  @Field(() => Int) costCents: number;
  @Field(() => ID, { nullable: true }) serviceItemId?: string | null;
}

@InputType('CreateMedicalRecordInput')
export class CreateMedicalRecordInputType {
  @Field(() => ID, { nullable: true }) appointmentId?: string | null;
  @Field(() => ID) patientId: string;
  @Field(() => String, { nullable: true }) kind?: string;
  @Field(() => String) notes: string;
  @Field(() => String, { nullable: true }) diagnosis?: string | null;
  @Field(() => String, { nullable: true }) visitSummary?: string | null;
  @Field(() => Float, { nullable: true }) weightKg?: number | null;
  @Field(() => [TreatmentInputType], { nullable: true }) treatments?: TreatmentInputType[];
}

@InputType('LabResultInput')
export class LabResultInputType {
  @Field(() => ID) patientId: string;
  @Field(() => ID, { nullable: true }) recordId?: string | null;
  @Field(() => String) testName: string;
  @Field(() => String) resultValue: string;
  @Field(() => String, { nullable: true }) unit?: string | null;
  @Field(() => String, { nullable: true }) referenceRange?: string | null;
  @Field(() => String, { nullable: true }) flag?: string;
  @Field(() => String) collectedOn: string;
}

@InputType('VaccinationInput')
export class VaccinationInputType {
  @Field(() => ID) patientId: string;
  @Field(() => String) vaccine: string;
  @Field(() => String, { nullable: true }) batchNumber?: string | null;
  @Field(() => String) administeredOn: string;
  @Field(() => String, { nullable: true }) dueOn?: string | null;
}

@InputType('TreatmentTemplateInput')
export class TreatmentTemplateInputType {
  @Field(() => String) name: string;
  @Field(() => String, { nullable: true }) notes?: string | null;
  @Field(() => String, { nullable: true }) diagnosis?: string | null;
  @Field(() => [TreatmentInputType]) treatments: TreatmentInputType[];
}

@InputType('UploadInput')
export class UploadInputType {
  @Field(() => ID) patientId: string;
  @Field(() => ID, { nullable: true }) recordId?: string | null;
  @Field(() => String) category: string;
  @Field(() => String) fileName: string;
  @Field(() => String) fileType: string;
  @Field(() => Int) sizeBytes: number;
}
