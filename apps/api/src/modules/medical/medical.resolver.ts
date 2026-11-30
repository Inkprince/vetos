import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '@vetos/auth';
import { CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import {
  type CreateMedicalRecordInput,
  type LabResultInput,
  type TreatmentInput,
  type TreatmentTemplateInput,
  type UploadInput,
  type VaccinationInput,
  createMedicalRecordSchema,
  labResultSchema,
  treatmentSchema,
  treatmentTemplateSchema,
  uploadSchema,
  vaccinationSchema,
} from '@vetos/validators';
import { PaginationInput, ZodPipe } from '../../common/graphql';
import type { GraphQLContext } from '../../common/loaders';
import { Patient } from '../patients/patients.types';
import { PersonSummary } from '../staff/staff.types';
import { MedicalService } from './medical.service';
import {
  Attachment,
  CreateMedicalRecordInputType,
  LabResult,
  LabResultInputType,
  MedicalRecord,
  MedicalRecordConnection,
  TimelineEntry,
  Treatment,
  TreatmentInputType,
  TreatmentTemplate,
  TreatmentTemplateInputType,
  UploadInputType,
  UploadTicket,
  Vaccination,
  VaccinationDue,
  VaccinationInputType,
} from './medical.types';

@Resolver(() => MedicalRecord)
export class MedicalResolver {
  constructor(@Inject(MedicalService) private readonly medical: MedicalService) {}

  @RequirePermissions('records:read')
  @Query(() => MedicalRecordConnection)
  medicalHistory(
    @Args('patientId', { type: () => ID }) patientId: string,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.medical.history(patientId, pagination ?? {});
  }

  @RequirePermissions('records:read')
  @Query(() => [TimelineEntry])
  patientTimeline(@Args('patientId', { type: () => ID }) patientId: string) {
    return this.medical.timeline(patientId);
  }

  @RequirePermissions('patients:read')
  @Query(() => [VaccinationDue])
  vaccinationsDue(@Args('withinDays', { type: () => Int, defaultValue: 30 }) withinDays: number) {
    return this.medical.vaccinationsDue(withinDays);
  }

  @RequirePermissions('records:read')
  @Query(() => [TreatmentTemplate])
  treatmentTemplates() {
    return this.medical.templates();
  }

  @RequirePermissions('records:write')
  @Mutation(() => MedicalRecord)
  createMedicalRecord(
    @CurrentUser() user: AuthUser,
    @Args(
      'input',
      { type: () => CreateMedicalRecordInputType },
      new ZodPipe(createMedicalRecordSchema),
    )
    input: CreateMedicalRecordInput,
  ) {
    return this.medical.createRecord(user, input);
  }

  @RequirePermissions('records:write')
  @Mutation(() => Treatment)
  addTreatment(
    @Args('recordId', { type: () => ID }) recordId: string,
    @Args('input', { type: () => TreatmentInputType }, new ZodPipe(treatmentSchema))
    input: TreatmentInput,
  ) {
    return this.medical.addTreatment(recordId, input);
  }

  @RequirePermissions('clinical:write')
  @Mutation(() => LabResult)
  addLabResult(
    @Args('input', { type: () => LabResultInputType }, new ZodPipe(labResultSchema))
    input: LabResultInput,
  ) {
    return this.medical.addLabResult(input);
  }

  @RequirePermissions('clinical:write')
  @Mutation(() => Vaccination)
  addVaccination(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => VaccinationInputType }, new ZodPipe(vaccinationSchema))
    input: VaccinationInput,
  ) {
    return this.medical.addVaccination(user, input);
  }

  @RequirePermissions('clinical:write')
  @Mutation(() => UploadTicket)
  requestUpload(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => UploadInputType }, new ZodPipe(uploadSchema)) input: UploadInput,
  ) {
    return this.medical.requestUpload(user, input);
  }

  @RequirePermissions('clinical:write')
  @Mutation(() => Attachment)
  completeUpload(@Args('id', { type: () => ID }) id: string) {
    return this.medical.completeUpload(id);
  }

  @RequirePermissions('clinical:write')
  @Mutation(() => Boolean)
  deleteAttachment(@Args('id', { type: () => ID }) id: string) {
    return this.medical.deleteAttachment(id);
  }

  @RequirePermissions('records:write')
  @Mutation(() => TreatmentTemplate)
  saveTreatmentTemplate(
    @Args('id', { type: () => ID, nullable: true }) id: string | null,
    @Args('input', { type: () => TreatmentTemplateInputType }, new ZodPipe(treatmentTemplateSchema))
    input: TreatmentTemplateInput,
  ) {
    return this.medical.saveTemplate(id ?? null, input);
  }

  @RequirePermissions('records:write')
  @Mutation(() => Boolean)
  deleteTreatmentTemplate(@Args('id', { type: () => ID }) id: string) {
    return this.medical.deleteTemplate(id);
  }

  @ResolveField(() => PersonSummary, { nullable: true })
  vet(@Parent() r: MedicalRecord, @Context() { loaders }: GraphQLContext) {
    return loaders.person.load(r.vetId);
  }

  @ResolveField(() => [Treatment])
  treatments(@Parent() r: MedicalRecord, @Context() { loaders }: GraphQLContext) {
    return loaders.treatmentsByRecord.load(r.id);
  }

  @ResolveField(() => [Attachment])
  attachments(@Parent() r: MedicalRecord, @Context() { loaders }: GraphQLContext) {
    return loaders.attachmentsByRecord.load(r.id);
  }
}

@Resolver(() => Attachment)
export class AttachmentResolver {
  constructor(@Inject(MedicalService) private readonly medical: MedicalService) {}

  @ResolveField(() => String, { nullable: true, description: 'Signed, valid for five minutes' })
  downloadUrl(@Parent() a: Attachment) {
    return this.medical.downloadUrl(a);
  }
}

@Resolver(() => VaccinationDue)
export class VaccinationDueResolver {
  @ResolveField(() => Patient, { nullable: true })
  patient(@Parent() v: VaccinationDue, @Context() { loaders }: GraphQLContext) {
    return loaders.patient.load(v.patientId);
  }
}
