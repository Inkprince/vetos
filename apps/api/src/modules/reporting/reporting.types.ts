import { Field, Float, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { JsonScalar } from '../../common/graphql';

@ObjectType()
export class DailyPoint {
  @Field(() => String) date: string;
  @Field(() => Int) appointments: number;
  @Field(() => Int) revenueCents: number;
}

@ObjectType()
export class NamedValue {
  @Field(() => String) name: string;
  @Field(() => Int) count: number;
  @Field(() => Int) valueCents: number;
}

@ObjectType()
export class StaffUtilisation {
  @Field(() => ID) userId: string;
  @Field(() => String) name: string;
  @Field(() => Int) rosteredMinutes: number;
  @Field(() => Int) bookedMinutes: number;
  @Field(() => Float, { description: '0 to 1' }) utilisation: number;
}

@ObjectType()
export class ClinicDashboard {
  @Field(() => ID) clinicId: string;
  @Field(() => Int) appointments: number;
  @Field(() => Int) completed: number;
  @Field(() => Int) revenueCents: number;
  @Field(() => Float, { description: '0 to 1, of visits that were due' }) noShowRate: number;
  @Field(() => Float, { nullable: true }) averageConsultMinutes: number | null;
  @Field(() => [DailyPoint]) daily: DailyPoint[];
  @Field(() => [NamedValue]) byType: NamedValue[];
  @Field(() => [StaffUtilisation]) staff: StaffUtilisation[];
}

@ObjectType()
export class ClinicComparison {
  @Field(() => ID) clinicId: string;
  @Field(() => String) name: string;
  @Field(() => Int) appointments: number;
  @Field(() => Int) revenueCents: number;
  @Field(() => Int) outstandingCents: number;
  @Field(() => Float) noShowRate: number;
  @Field(() => Float) utilisation: number;
  @Field(() => Float, { description: 'Patients seen per staff member' }) patientsPerStaff: number;
  @Field(() => Float, { description: 'Share of completed visits with a medical record' })
  recordCompliance: number;
}

@ObjectType()
export class GroupDashboard {
  @Field(() => ID) orgId: string;
  @Field(() => Int) revenueCents: number;
  @Field(() => Int) appointments: number;
  @Field(() => [ClinicComparison]) clinics: ClinicComparison[];
  @Field(() => [DailyPoint]) daily: DailyPoint[];
  @Field(() => [NamedValue], { description: 'Monday first' }) busiestDays: NamedValue[];
  @Field(() => [NamedValue]) topServices: NamedValue[];
}

@ObjectType()
export class ReportExport {
  @Field(() => ID) id: string;
  orgId: string;
  tenantId: string | null;
  @Field(() => String) kind: string;
  @Field(() => String) format: string;
  @Field(() => JsonScalar) params: object;
  @Field(() => String) status: string;
  @Field(() => String, { nullable: true }) error: string | null;
  @Field(() => Date) createdAt: Date;
  fileKey: string | null;
}

@InputType('ReportRequestInput')
export class ReportRequestInputType {
  @Field(() => String, { description: 'revenue, appointments, outstanding or staff_utilisation' })
  kind: string;
  @Field(() => String, { description: 'csv or pdf' }) format: string;
  @Field(() => String) from: string;
  @Field(() => String) to: string;
  @Field(() => [ID], {
    nullable: true,
    description: 'Clinics to include. Defaults to all you can report on.',
  })
  tenantIds?: string[] | null;
}
