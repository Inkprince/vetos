import { Field, Float, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import {
  ConnectionOf,
  InvoiceStatusEnum,
  JsonScalar,
  PaymentKindEnum,
  PaymentMethodEnum,
} from '../../common/graphql';

@ObjectType()
export class InvoiceLineItem {
  @Field(() => ID) id: string;
  invoiceId: string;
  @Field(() => String) description: string;
  @Field(() => Float) quantity: number;
  @Field(() => Int) unitPriceCents: number;
  @Field(() => Int) taxRateBp: number;
  @Field(() => Int) totalCents: number;
}

@ObjectType()
export class Payment {
  @Field(() => ID) id: string;
  invoiceId: string;
  @Field(() => Int, { description: 'Negative for refunds' }) amountCents: number;
  @Field(() => PaymentMethodEnum) method: string;
  @Field(() => PaymentKindEnum) kind: string;
  @Field(() => String, { nullable: true }) reference: string | null;
  @Field(() => Date) receivedAt: Date;
}

@ObjectType()
export class PaymentPlanInstalment {
  @Field(() => ID) id: string;
  invoiceId: string;
  @Field(() => Int) sequence: number;
  @Field(() => String) dueDate: string;
  @Field(() => Int) amountCents: number;
}

@ObjectType()
export class Invoice {
  @Field(() => ID) id: string;
  @Field(() => String) number: string;
  ownerId: string;
  @Field(() => ID, { nullable: true }) appointmentId: string | null;
  @Field(() => InvoiceStatusEnum) status: string;
  @Field(() => String) currency: string;
  @Field(() => Int) subtotalCents: number;
  @Field(() => Int) taxCents: number;
  @Field(() => Int) totalCents: number;
  @Field(() => Int) paidCents: number;
  @Field(() => Int) balanceCents: number;
  @Field(() => String) issuedOn: string;
  @Field(() => String) dueDate: string;
  @Field(() => Date, { nullable: true }) paidAt: Date | null;
}

@ObjectType()
export class InvoiceConnection extends ConnectionOf(Invoice, 'Invoice') {}

@ObjectType()
export class BillingSummary {
  @Field(() => Int) outstandingCents: number;
  @Field(() => Int) overdueCents: number;
  @Field(() => Int) overdueCount: number;
  @Field(() => Int) collectedTodayCents: number;
  @Field(() => Int) needsReviewCount: number;
}

@ObjectType()
export class ServiceItem {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true, description: 'Null for the group price list' }) tenantId:
    string | null;
  @Field(() => String) code: string;
  @Field(() => String) name: string;
  @Field(() => String) category: string;
  @Field(() => Int) unitPriceCents: number;
  @Field(() => Int) taxRateBp: number;
  @Field(() => Boolean) active: boolean;
}

@ObjectType()
export class ReconciliationReport {
  @Field(() => ID) id: string;
  @Field(() => String) businessDate: string;
  @Field(() => String) status: string;
  @Field(() => Int) invoicedCents: number;
  @Field(() => Int) collectedCents: number;
  @Field(() => Int) outstandingCents: number;
  @Field(() => JsonScalar) byMethod: object;
  @Field(() => Int) unbilledAppointments: number;
  @Field(() => JsonScalar) discrepancies: object;
}

@InputType()
export class InvoiceFilterInput {
  @Field(() => [InvoiceStatusEnum], { nullable: true }) status?: string[] | null;
  @Field(() => ID, { nullable: true }) ownerId?: string | null;
  @Field(() => String, { nullable: true, description: 'Invoice number or owner name' }) search?:
    string | null;
}

@InputType('PaymentInput')
export class PaymentInputType {
  @Field(() => Int) amountCents: number;
  @Field(() => PaymentMethodEnum) method: string;
  @Field(() => PaymentKindEnum, { nullable: true }) kind?: string;
  @Field(() => String, { nullable: true }) reference?: string | null;
  @Field(() => String) idempotencyKey: string;
}

@InputType('PaymentPlanInput')
export class PaymentPlanInputType {
  @Field(() => ID) invoiceId: string;
  @Field(() => Int) instalments: number;
  @Field(() => String) firstDueDate: string;
  @Field(() => Int) intervalWeeks: number;
}

@InputType('ServiceItemInput')
export class ServiceItemInputType {
  @Field(() => String) code: string;
  @Field(() => String) name: string;
  @Field(() => String) category: string;
  @Field(() => Int) unitPriceCents: number;
  @Field(() => Int) taxRateBp: number;
  @Field(() => Boolean, { nullable: true }) active?: boolean;
}
