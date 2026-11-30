import { Inject, Injectable, Module } from '@nestjs/common';
import { Args, Field, ID, InputType, Mutation, ObjectType, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '@vetos/auth';
import { CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import { Database } from '@vetos/db';
import { type StoragePort, patientRecordPdf } from '@vetos/jobs';
import { AppError, type AppointmentType, localDate } from '@vetos/utils';
import { FieldCipher } from '@vetos/utils/server';
import {
  type BookAppointmentInput,
  type OwnerInput,
  type PetProfileInput,
  type UpdatePetProfileInput,
  bookAppointmentSchema,
  isoDate,
  ownerSchema,
  petProfileSchema,
  updatePetProfileSchema,
} from '@vetos/validators';
import type { Config } from '../../config';
import { AppointmentTypeEnum, ZodPipe } from '../../common/graphql';
import { CIPHER, CONFIG, DATABASE, STORAGE } from '../../common/tokens';
import { AppointmentsModule } from '../appointments/appointments.module';
import { AppointmentsService } from '../appointments/appointments.service';
import {
  Appointment,
  AvailableSlot,
  BookAppointmentInputType,
} from '../appointments/appointments.types';
import { AuditModule, AuditService } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { BillingService } from '../billing/billing.service';
import { Invoice } from '../billing/billing.types';
import { MedicalModule } from '../medical/medical.module';
import { MedicalRepository } from '../medical/medical.repository';
import { MedicalService } from '../medical/medical.service';
import { Attachment, UploadTicket } from '../medical/medical.types';
import { PatientsModule } from '../patients/patients.module';
import { PatientsService } from '../patients/patients.service';
import { Owner, OwnerInputType, Patient, PetProfileInputType } from '../patients/patients.types';
import { StaffModule, StaffService } from '../staff/staff.module';
import { PersonSummary } from '../staff/staff.types';
import { TenancyModule } from '../tenancy/tenancy.module';
import { TenancyService } from '../tenancy/tenancy.service';

@InputType()
export class PetPhotoInput {
  @Field(() => ID) petId: string;
  @Field(() => String) fileName: string;
  @Field(() => String) fileType: string;
  @Field(() => Number) sizeBytes: number;
}

@ObjectType()
export class PortalClinic {
  @Field(() => ID) id: string;
  @Field(() => String) name: string;
  @Field(() => String) timezone: string;
  @Field(() => String, { nullable: true }) phone: string | null;
  @Field(() => String, { nullable: true }) address: string | null;
  @Field(() => String) primaryColour: string;
}

/**
 * Everything a pet owner can do. RLS limits them to their clinic; this service limits them to their
 * own animals. A pet that is not theirs is reported as not found, so ids cannot be probed.
 */
@Injectable()
export class PortalService {
  constructor(
    @Inject(PatientsService) private readonly patients: PatientsService,
    @Inject(AppointmentsService) private readonly appointments: AppointmentsService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(MedicalService) private readonly medical: MedicalService,
    @Inject(MedicalRepository) private readonly medicalRepository: MedicalRepository,
    @Inject(StaffService) private readonly staff: StaffService,
    @Inject(TenancyService) private readonly tenancy: TenancyService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CIPHER) private readonly cipher: FieldCipher,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  profile(user: AuthUser): Promise<Owner> {
    return this.patients.ownerByUser(user.userId);
  }

  async updateProfile(user: AuthUser, input: OwnerInput): Promise<Owner> {
    const owner = await this.profile(user);
    return this.patients.updateOwner(owner.id, input);
  }

  async clinic(): Promise<PortalClinic> {
    const c = await this.tenancy.current();
    return {
      id: c.id,
      name: c.name,
      timezone: c.timezone,
      phone: c.phone,
      address: c.address,
      primaryColour: (c.branding as { primaryColour?: string }).primaryColour ?? '#0f6b5c',
    };
  }

  async pets(user: AuthUser): Promise<Patient[]> {
    return this.patients.byOwner((await this.profile(user)).id);
  }

  async pet(user: AuthUser, id: string): Promise<Patient> {
    const pet = (await this.pets(user)).find((p) => p.id === id);
    if (!pet) throw AppError.notFound('Pet');
    return pet;
  }

  async addPet(user: AuthUser, input: PetProfileInput): Promise<Patient> {
    const owner = await this.profile(user);
    return this.patients.create({ ...input, ownerId: owner.id, allergies: [] });
  }

  async updatePet(user: AuthUser, id: string, input: UpdatePetProfileInput): Promise<Patient> {
    await this.pet(user, id);
    return this.patients.update(id, input);
  }

  async requestPhoto(user: AuthUser, input: PetPhotoInput): Promise<UploadTicket> {
    await this.pet(user, input.petId);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(input.fileType)) {
      throw AppError.validation('Choose a JPEG, PNG or WebP photo.', 'fileType');
    }
    if (
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > 10_000_000
    ) {
      throw AppError.validation('Choose a photo under 10 MB.', 'sizeBytes');
    }
    return this.medical.requestUpload(user, {
      patientId: input.petId,
      category: 'photo',
      fileName: input.fileName.replace(/[\\/]/g, '_').slice(0, 200),
      fileType: input.fileType as 'image/jpeg',
      sizeBytes: input.sizeBytes,
    });
  }

  async completePhoto(user: AuthUser, attachmentId: string): Promise<Attachment> {
    const attachment = await this.medical.attachment(attachmentId);
    await this.pet(user, attachment.patientId);
    if (attachment.category !== 'photo') throw AppError.notFound('File');
    return this.medical.completeUpload(attachmentId);
  }

  vets() {
    return this.staff.vets();
  }

  slots(date: string, type: AppointmentType, vetId: string | null) {
    return this.appointments.slots({ date, type, vetId });
  }

  async myAppointments(user: AuthUser): Promise<Appointment[]> {
    const pets = await this.pets(user);
    return this.appointments.byPatients(pets.map((p) => p.id));
  }

  async book(user: AuthUser, input: BookAppointmentInput): Promise<Appointment> {
    await this.pet(user, input.patientId);
    return this.appointments.book(user, input);
  }

  async cancel(user: AuthUser, id: string): Promise<Appointment> {
    const appointment = (await this.myAppointments(user)).find((a) => a.id === id);
    if (!appointment) throw AppError.notFound('Appointment');
    if (appointment.startTime.getTime() - Date.now() < 2 * 3_600_000) {
      throw AppError.validation('Please call the clinic to cancel within two hours of the visit.');
    }
    return this.appointments.cancel(user, id, 'Cancelled online');
  }

  async invoices(user: AuthUser): Promise<Invoice[]> {
    return this.billing.byOwner((await this.profile(user)).id);
  }

  async invoice(user: AuthUser, id: string): Promise<Invoice> {
    const invoice = (await this.invoices(user)).find((i) => i.id === id);
    if (!invoice) throw AppError.notFound('Invoice');
    return invoice;
  }

  async pay(user: AuthUser, id: string): Promise<string> {
    await this.invoice(user, id);
    return this.billing.checkout(id, `${this.config.PORTAL_URL}/invoices/${id}`);
  }

  async invoicePdf(user: AuthUser, id: string): Promise<string> {
    await this.invoice(user, id);
    return this.billing.pdfUrl(id);
  }

  /** The owner's right to a copy of their pet's records. */
  async exportRecords(user: AuthUser, petId: string): Promise<string> {
    const pet = await this.pet(user, petId);
    const { name: clinicName, timezone } = await this.tenancy.current();
    const history = await this.medicalRepository.history(petId, { first: 100 });
    const records = history.edges.map((e) => e.node);
    const treatments = await this.medicalRepository.treatmentsByRecords(records.map((r) => r.id));
    const people = new Map((await this.staff.vets()).map((v) => [v.id, v.fullName]));
    const [vaccinations = []] = await this.medicalRepository.vaccinationsByPatients([petId]);
    const pdf = await patientRecordPdf({
      clinicName,
      patient: pet,
      visits: records.map((r, n) => ({
        date: localDate(r.createdAt, timezone),
        vet: people.get(r.vetId) ?? 'Clinic vet',
        summary:
          this.cipher.decryptNullable(r.summaryEnc) ?? 'No summary was recorded for this visit.',
        treatments: (treatments[n] ?? []).map((t) => t.name),
      })),
      vaccinations: vaccinations.map((v) => ({
        vaccine: v.vaccine,
        givenOn: v.administeredOn,
        dueOn: v.dueOn,
      })),
    });
    const key = `${this.db.tenantId}/exports/${petId}.pdf`;
    await this.storage.write(key, pdf, 'application/pdf');
    await this.audit.record('export', 'patient', petId);
    return this.storage.signDownload(key, `${pet.name} records.pdf`, 'application/pdf');
  }
}

@RequirePermissions('portal:access')
@Resolver()
export class PortalResolver {
  constructor(@Inject(PortalService) private readonly portal: PortalService) {}

  @Query(() => PortalClinic)
  myClinic() {
    return this.portal.clinic();
  }

  @Query(() => Owner)
  myProfile(@CurrentUser() user: AuthUser) {
    return this.portal.profile(user);
  }

  @Mutation(() => Owner)
  updateMyProfile(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => OwnerInputType }, new ZodPipe(ownerSchema)) input: OwnerInput,
  ) {
    return this.portal.updateProfile(user, input);
  }

  @Query(() => [Patient])
  myPets(@CurrentUser() user: AuthUser) {
    return this.portal.pets(user);
  }

  @Query(() => Patient)
  myPet(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.portal.pet(user, id);
  }

  @Mutation(() => Patient)
  addMyPet(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => PetProfileInputType }, new ZodPipe(petProfileSchema))
    input: PetProfileInput,
  ) {
    return this.portal.addPet(user, input);
  }

  @Mutation(() => Patient)
  updateMyPet(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => PetProfileInputType }, new ZodPipe(updatePetProfileSchema))
    input: UpdatePetProfileInput,
  ) {
    return this.portal.updatePet(user, id, input);
  }

  @Mutation(() => UploadTicket)
  requestPetPhoto(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => PetPhotoInput }) input: PetPhotoInput,
  ) {
    return this.portal.requestPhoto(user, input);
  }

  @Mutation(() => Attachment)
  completePetPhoto(
    @CurrentUser() user: AuthUser,
    @Args('attachmentId', { type: () => ID }) id: string,
  ) {
    return this.portal.completePhoto(user, id);
  }

  @Query(() => [PersonSummary])
  bookableVets() {
    return this.portal.vets();
  }

  @Query(() => [AvailableSlot])
  bookableSlots(
    @Args('date', { type: () => String }, new ZodPipe(isoDate)) date: string,
    @Args('type', { type: () => AppointmentTypeEnum }) type: AppointmentType,
    @Args('vetId', { type: () => ID, nullable: true }) vetId: string | null,
  ) {
    return this.portal.slots(date, type, vetId ?? null);
  }

  @Query(() => [Appointment])
  myAppointments(@CurrentUser() user: AuthUser) {
    return this.portal.myAppointments(user);
  }

  @Mutation(() => Appointment)
  bookAppointment(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => BookAppointmentInputType }, new ZodPipe(bookAppointmentSchema))
    input: BookAppointmentInput,
  ) {
    return this.portal.book(user, input);
  }

  @Mutation(() => Appointment)
  cancelMyAppointment(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.portal.cancel(user, id);
  }

  @Query(() => [Invoice])
  myInvoices(@CurrentUser() user: AuthUser) {
    return this.portal.invoices(user);
  }

  @Query(() => Invoice)
  myInvoice(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.portal.invoice(user, id);
  }

  @Mutation(() => String, { description: 'Where to send the browser to pay' })
  payMyInvoice(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.portal.pay(user, id);
  }

  @Mutation(() => String, { description: 'A signed link to the invoice PDF' })
  myInvoicePdf(@CurrentUser() user: AuthUser, @Args('id', { type: () => ID }) id: string) {
    return this.portal.invoicePdf(user, id);
  }

  @Mutation(() => String, { description: 'A signed link to a PDF of the pet’s records' })
  exportPetRecords(
    @CurrentUser() user: AuthUser,
    @Args('petId', { type: () => ID }) petId: string,
  ) {
    return this.portal.exportRecords(user, petId);
  }
}

@Module({
  imports: [
    AppointmentsModule,
    AuditModule,
    BillingModule,
    MedicalModule,
    PatientsModule,
    StaffModule,
    TenancyModule,
  ],
  providers: [PortalService, PortalResolver],
})
export class PortalModule {}
