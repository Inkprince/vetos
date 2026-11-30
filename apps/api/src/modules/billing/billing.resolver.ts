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
import { RequirePermissions } from '@vetos/auth/nest';
import {
  type PaymentInput,
  type PaymentPlanInput,
  type ServiceItemInput,
  paymentPlanSchema,
  paymentSchema,
  serviceItemSchema,
} from '@vetos/validators';
import { PaginationInput, ZodPipe } from '../../common/graphql';
import type { GraphQLContext } from '../../common/loaders';
import { Owner } from '../patients/patients.types';
import { BillingService } from './billing.service';
import {
  BillingSummary,
  Invoice,
  InvoiceConnection,
  InvoiceFilterInput,
  InvoiceLineItem,
  Payment,
  PaymentInputType,
  PaymentPlanInputType,
  PaymentPlanInstalment,
  ReconciliationReport,
  ServiceItem,
  ServiceItemInputType,
} from './billing.types';

@Resolver(() => Invoice)
export class BillingResolver {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}

  @RequirePermissions('billing:read')
  @Query(() => InvoiceConnection, { name: 'invoices' })
  list(
    @Args('filters', { type: () => InvoiceFilterInput, nullable: true })
    filters: InvoiceFilterInput | null,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput | null,
  ) {
    return this.billing.list(filters ?? {}, pagination ?? {});
  }

  @RequirePermissions('billing:read')
  @Query(() => Invoice)
  invoice(@Args('id', { type: () => ID }) id: string) {
    return this.billing.find(id);
  }

  @RequirePermissions('billing:read')
  @Query(() => BillingSummary)
  billingSummary() {
    return this.billing.summary();
  }

  @RequirePermissions('appointments:read')
  @Query(() => [ServiceItem])
  serviceItems(
    @Args('includeInactive', { type: () => Boolean, defaultValue: false }) includeInactive: boolean,
  ) {
    return this.billing.services(includeInactive);
  }

  @RequirePermissions('reports:read')
  @Query(() => [ReconciliationReport])
  reconciliationReports(@Args('limit', { type: () => Int, defaultValue: 30 }) limit: number) {
    return this.billing.reconciliations(limit);
  }

  @RequirePermissions('billing:write')
  @Mutation(() => Invoice)
  generateInvoice(@Args('appointmentId', { type: () => ID }) appointmentId: string) {
    return this.billing.generateForAppointment(appointmentId);
  }

  @RequirePermissions('payments:write')
  @Mutation(() => Invoice)
  recordPayment(
    @Args('invoiceId', { type: () => ID }) invoiceId: string,
    @Args('input', { type: () => PaymentInputType }, new ZodPipe(paymentSchema))
    input: PaymentInput,
  ) {
    return this.billing.recordPayment(invoiceId, input);
  }

  @RequirePermissions('payments:write')
  @Mutation(() => Invoice)
  createPaymentPlan(
    @Args('input', { type: () => PaymentPlanInputType }, new ZodPipe(paymentPlanSchema))
    input: PaymentPlanInput,
  ) {
    return this.billing.createPlan(input);
  }

  @RequirePermissions('billing:write', 'payments:write')
  @Mutation(() => Invoice)
  voidInvoice(@Args('id', { type: () => ID }) id: string) {
    return this.billing.void(id);
  }

  @RequirePermissions('billing:read')
  @Mutation(() => String, { description: 'A signed link to the invoice PDF' })
  invoicePdfUrl(@Args('id', { type: () => ID }) id: string) {
    return this.billing.pdfUrl(id);
  }

  @RequirePermissions('catalogue:manage')
  @Mutation(() => ServiceItem)
  saveServiceItem(
    @Args('input', { type: () => ServiceItemInputType }, new ZodPipe(serviceItemSchema))
    input: ServiceItemInput,
  ) {
    return this.billing.saveService(input);
  }

  @ResolveField(() => Owner, { nullable: true })
  owner(@Parent() i: Invoice, @Context() { loaders }: GraphQLContext) {
    return loaders.owner.load(i.ownerId);
  }

  @ResolveField(() => [InvoiceLineItem])
  items(@Parent() i: Invoice, @Context() { loaders }: GraphQLContext) {
    return loaders.linesByInvoice.load(i.id);
  }

  @ResolveField(() => [Payment])
  payments(@Parent() i: Invoice, @Context() { loaders }: GraphQLContext) {
    return loaders.paymentsByInvoice.load(i.id);
  }

  @ResolveField(() => [PaymentPlanInstalment])
  instalments(@Parent() i: Invoice, @Context() { loaders }: GraphQLContext) {
    return loaders.planByInvoice.load(i.id);
  }
}
