import { Field, ID, InputType, ObjectType } from '@nestjs/graphql';
import { visibleTo } from '../../common/graphql';

@ObjectType({ description: 'A person as other staff and owners see them' })
export class PersonSummary {
  @Field(() => ID) id: string;
  @Field(() => String) fullName: string;
  @Field(() => String) role: string;
}

@ObjectType()
export class StaffMember extends PersonSummary {
  @Field(() => String, { nullable: true, middleware: [visibleTo('staff:manage')] }) email:
    string | null;
  @Field(() => Boolean) active: boolean;
  @Field(() => String, { nullable: true }) title: string | null;
  @Field(() => [String]) qualifications: string[];
  @Field(() => String, { nullable: true }) shiftPreferences: string | null;
  @Field(() => Date, { nullable: true, middleware: [visibleTo('staff:manage')] })
  lastLoginAt: Date | null;
  @Field(() => [ID]) assignedClinicIds: string[];
}

@InputType('StaffInput')
export class StaffInputType {
  @Field(() => String) fullName: string;
  @Field(() => String) email: string;
  @Field(() => String) role: string;
  @Field(() => String, { nullable: true }) title?: string | null;
  @Field(() => [String], { nullable: true }) qualifications?: string[];
  @Field(() => String, { nullable: true }) shiftPreferences?: string | null;
  @Field(() => [ID], { nullable: true }) assignedTenantIds?: string[];
}

@ObjectType()
export class Shift {
  @Field(() => ID) id: string;
  @Field(() => ID) userId: string;
  @Field(() => String) userName: string;
  @Field(() => String) role: string;
  @Field(() => Date) startTime: Date;
  @Field(() => Date) endTime: Date;
  @Field(() => String, { nullable: true }) notes: string | null;
}

@InputType('ShiftInput')
export class ShiftInputType {
  @Field(() => ID) userId: string;
  @Field(() => String) date: string;
  @Field(() => String) startTime: string;
  @Field(() => String) endTime: string;
  @Field(() => String, { nullable: true }) notes?: string | null;
}

@ObjectType()
export class Unavailability {
  @Field(() => ID) id: string;
  @Field(() => ID) userId: string;
  @Field(() => String) userName: string;
  @Field(() => String) fromDate: string;
  @Field(() => String) toDate: string;
  @Field(() => String, { nullable: true }) reason: string | null;
}

@InputType('UnavailabilityInput')
export class UnavailabilityInputType {
  @Field(() => ID, { nullable: true, description: 'Defaults to yourself' }) userId?: string | null;
  @Field(() => String) from: string;
  @Field(() => String) to: string;
  @Field(() => String, { nullable: true }) reason?: string | null;
}
