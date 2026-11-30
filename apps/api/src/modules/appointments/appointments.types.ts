import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { AppointmentStatusEnum, AppointmentTypeEnum, ConnectionOf } from '../../common/graphql';

@ObjectType()
export class Appointment {
  @Field(() => ID) id: string;
  patientId: string;
  vetId: string;
  @Field(() => ID, { nullable: true }) seriesId: string | null;
  @Field(() => Date) startTime: Date;
  @Field(() => Date) endTime: Date;
  @Field(() => AppointmentStatusEnum) status: string;
  @Field(() => AppointmentTypeEnum) type: string;
  @Field(() => String, { nullable: true }) reason: string | null;
  @Field(() => String, { nullable: true }) cancelReason: string | null;
  @Field(() => String) source: string;
  @Field(() => Date, { nullable: true }) startedAt: Date | null;
  @Field(() => Date, { nullable: true }) completedAt: Date | null;
}

@ObjectType()
export class AppointmentConnection extends ConnectionOf(Appointment, 'Appointment') {}

@ObjectType()
export class AvailableSlot {
  @Field(() => ID) vetId: string;
  @Field(() => String) vetName: string;
  @Field(() => Date) startTime: Date;
  @Field(() => Date) endTime: Date;
}

@ObjectType()
export class WalkIn {
  @Field(() => ID) id: string;
  patientId: string;
  @Field(() => String) reason: string;
  @Field(() => String) priority: string;
  @Field(() => String) status: string;
  @Field(() => Date) arrivedAt: Date;
  @Field(() => Int, { description: 'Position in the queue, from 1' }) position: number;
}

@InputType()
export class RecurrenceInput {
  @Field(() => String, { description: 'day, week or month' }) unit: string;
  @Field(() => Int) interval: number;
  @Field(() => Int) count: number;
}

@InputType('CreateAppointmentInput')
export class CreateAppointmentInputType {
  @Field(() => ID) patientId: string;
  @Field(() => ID) vetId: string;
  @Field(() => String, { description: 'ISO 8601 with offset' }) startTime: string;
  @Field(() => String, { description: 'ISO 8601 with offset' }) endTime: string;
  @Field(() => AppointmentTypeEnum) type: string;
  @Field(() => String, { nullable: true }) reason?: string | null;
  @Field(() => RecurrenceInput, { nullable: true }) recurrence?: RecurrenceInput | null;
}

@InputType('TimeSlotInput')
export class TimeSlotInputType {
  @Field(() => String) startTime: string;
  @Field(() => String) endTime: string;
  @Field(() => ID, { nullable: true, description: 'Move to another vet' }) vetId?: string | null;
}

@InputType('WalkInInput')
export class WalkInInputType {
  @Field(() => ID) patientId: string;
  @Field(() => String) reason: string;
  @Field(() => String, { nullable: true }) priority?: string;
}

@InputType('BookAppointmentInput')
export class BookAppointmentInputType {
  @Field(() => ID) patientId: string;
  @Field(() => ID, { nullable: true, description: 'Omit for any available vet' }) vetId?:
    string | null;
  @Field(() => String) startTime: string;
  @Field(() => AppointmentTypeEnum) type: string;
  @Field(() => String, { nullable: true }) reason?: string | null;
}
