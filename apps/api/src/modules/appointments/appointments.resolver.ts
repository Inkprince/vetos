import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  ID,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '@vetos/auth';
import { CurrentUser, RequirePermissions } from '@vetos/auth/nest';
import type { AppointmentStatus, AppointmentType } from '@vetos/utils';
import {
  type CreateAppointmentInput,
  type DateRangeInput,
  type TimeSlotInput,
  type WalkInInput,
  createAppointmentSchema,
  dateRangeSchema,
  isoDate,
  timeSlotSchema,
  walkInSchema,
} from '@vetos/validators';
import {
  AppointmentStatusEnum,
  AppointmentTypeEnum,
  DateRangeInputType,
  PaginationInput,
  ZodPipe,
  visibleTo,
} from '../../common/graphql';
import type { GraphQLContext } from '../../common/loaders';
import { BillingService } from '../billing/billing.service';
import { Invoice } from '../billing/billing.types';
import { MedicalService } from '../medical/medical.service';
import { MedicalRecord } from '../medical/medical.types';
import { Patient } from '../patients/patients.types';
import { PersonSummary } from '../staff/staff.types';
import { AppointmentsService } from './appointments.service';
import {
  Appointment,
  AppointmentConnection,
  AvailableSlot,
  CreateAppointmentInputType,
  TimeSlotInputType,
  WalkIn,
  WalkInInputType,
} from './appointments.types';

@Resolver(() => Appointment)
export class AppointmentsResolver {
  constructor(
    @Inject(AppointmentsService) private readonly appointments: AppointmentsService,
    @Inject(MedicalService) private readonly medical: MedicalService,
    @Inject(BillingService) private readonly billing: BillingService,
  ) {}

  @RequirePermissions('appointments:read')
  @Query(() => AppointmentConnection, { name: 'appointments' })
  list(
    @Args('clinicId', { type: () => ID }) clinicId: string,
    @Args('dateRange', { type: () => DateRangeInputType }, new ZodPipe(dateRangeSchema))
    range: DateRangeInput,
    @Args('status', { type: () => AppointmentStatusEnum, nullable: true }) status: string | null,
    @Args('vetId', { type: () => ID, nullable: true }) vetId: string | null,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.appointments.list(
      { clinicId, range, status: status ?? null, vetId: vetId ?? null },
      pagination ?? {},
    );
  }

  @RequirePermissions('appointments:read')
  @Query(() => Appointment)
  appointment(@Args('id', { type: () => ID }) id: string) {
    return this.appointments.find(id);
  }

  @RequirePermissions('appointments:read')
  @Query(() => [AvailableSlot])
  availableSlots(
    @Args('date', { type: () => String }, new ZodPipe(isoDate)) date: string,
    @Args('type', { type: () => AppointmentTypeEnum }) type: AppointmentType,
    @Args('vetId', { type: () => ID, nullable: true }) vetId: string | null,
  ) {
    return this.appointments.slots({ date, type, vetId: vetId ?? null });
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Appointment)
  createAppointment(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => CreateAppointmentInputType }, new ZodPipe(createAppointmentSchema))
    input: CreateAppointmentInput,
  ) {
    return this.appointments.create(user, input);
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Appointment)
  rescheduleAppointment(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => ID }) id: string,
    @Args('newSlot', { type: () => TimeSlotInputType }, new ZodPipe(timeSlotSchema))
    slot: TimeSlotInput,
  ) {
    return this.appointments.reschedule(user, id, slot);
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Appointment)
  cancelAppointment(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => ID }) id: string,
    @Args('reason', { type: () => String, nullable: true }) reason: string | null,
  ) {
    return this.appointments.cancel(user, id, reason ?? null);
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Appointment)
  updateAppointmentStatus(
    @Args('id', { type: () => ID }) id: string,
    @Args('status', { type: () => AppointmentStatusEnum }) status: AppointmentStatus,
  ) {
    return this.appointments.setStatus(id, status);
  }

  @RequirePermissions('appointments:read')
  @Query(() => [WalkIn])
  walkIns() {
    return this.appointments.walkIns();
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => WalkIn)
  addWalkIn(
    @Args('input', { type: () => WalkInInputType }, new ZodPipe(walkInSchema)) input: WalkInInput,
  ) {
    return this.appointments.addWalkIn(input);
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Appointment)
  startWalkIn(
    @Args('id', { type: () => ID }) id: string,
    @Args('vetId', { type: () => ID }) vetId: string,
  ) {
    return this.appointments.startWalkIn(id, vetId);
  }

  @RequirePermissions('appointments:write')
  @Mutation(() => Boolean)
  removeWalkIn(@Args('id', { type: () => ID }) id: string) {
    return this.appointments.removeWalkIn(id);
  }

  @ResolveField(() => Patient, { nullable: true })
  patient(@Parent() a: Appointment, @Context() { loaders }: GraphQLContext) {
    return loaders.patient.load(a.patientId);
  }

  @ResolveField(() => PersonSummary, { nullable: true })
  vet(@Parent() a: Appointment, @Context() { loaders }: GraphQLContext) {
    return loaders.person.load(a.vetId);
  }

  @ResolveField(() => MedicalRecord, {
    nullable: true,
    middleware: [visibleTo('records:read', 'portal:access')],
  })
  async medicalRecord(@Parent() a: Appointment, @Context() { loaders }: GraphQLContext) {
    const row = await loaders.recordByAppointment.load(a.id);
    return row ? this.medical.present(row) : null;
  }

  @ResolveField(() => Invoice, {
    nullable: true,
    middleware: [visibleTo('billing:read', 'portal:access')],
  })
  async invoice(@Parent() a: Appointment, @Context() { loaders }: GraphQLContext) {
    const row = await loaders.invoiceByAppointment.load(a.id);
    return row ? this.billing.present(row) : null;
  }
}

@Resolver(() => WalkIn)
export class WalkInResolver {
  @ResolveField(() => Patient, { nullable: true })
  patient(@Parent() w: WalkIn, @Context() { loaders }: GraphQLContext) {
    return loaders.patient.load(w.patientId);
  }
}
