import { Inject, Injectable } from '@nestjs/common';
import { Database } from '@vetos/db';
import {
  type InvoiceGeneratorPort,
  type JobQueuePort,
  type StoragePort,
  createNotifications,
  invoicePdf,
  notifyAdmins,
} from '@vetos/jobs';
import {
  AppError,
  type Connection,
  type InvoiceStatus,
  type PageArgs,
  addDays,
  formatMoney,
  invoiceStatusFor,
  invoiceTotals,
  lineSubtotal,
  localDate,
  splitEvenly,
} from '@vetos/utils';
import type { PaymentInput, PaymentPlanInput, ServiceItemInput } from '@vetos/validators';
import type { PaymentEvent, PaymentGatewayPort } from '../../adapters/payments';
import { requestContext } from '../../common/request-context';
import { CLOCK, DATABASE, JOB_QUEUE, PAYMENTS, STORAGE } from '../../common/tokens';
import { AuditService } from '../audit/audit.module';
import { PatientsService } from '../patients/patients.service';
import { TenancyService } from '../tenancy/tenancy.service';
import { BillingRepository, type InvoiceRow } from './billing.repository';
import type { Invoice, InvoiceFilterInput } from './billing.types';

/** What a visit costs when the vet recorded no treatments. */
const CONSULT_CODE: Record<string, string> = { follow_up: 'CONSULT-FU', emergency: 'EMERG' };
const OPEN: readonly string[] = ['issued', 'partially_paid', 'overdue'];

@Injectable()
export class BillingService implements InvoiceGeneratorPort {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(PatientsService) private readonly patients: PatientsService,
    @Inject(TenancyService) private readonly tenancy: TenancyService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueuePort,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(PAYMENTS) private readonly gateway: PaymentGatewayPort,
    @Inject(CLOCK) private readonly clock: () => Date,
  ) {}

  present(row: InvoiceRow): Invoice {
    return { ...row, balanceCents: row.status === 'void' ? 0 : row.totalCents - row.paidCents };
  }

  async list(filter: InvoiceFilterInput, page: PageArgs): Promise<Connection<Invoice>> {
    const c = await this.repository.list(filter, page);
    return { ...c, edges: c.edges.map((e) => ({ ...e, node: this.present(e.node) })) };
  }

  async find(id: string): Promise<Invoice> {
    return this.present(await this.repository.find(id));
  }

  async byOwner(ownerId: string): Promise<Invoice[]> {
    return (await this.repository.byOwner(ownerId)).map((r) => this.present(r));
  }

  private async today(): Promise<{ today: string; timezone: string }> {
    const { timezone } = await this.tenancy.current();
    return { today: localDate(this.clock(), timezone), timezone };
  }

  /** Safe to call any number of times: one appointment has at most one live invoice. */
  async generateForAppointment(appointmentId: string): Promise<Invoice> {
    const settings = await this.tenancy.settings();
    const { today } = await this.today();
    return this.db.transaction(async () => {
      const [existing] = await this.repository.byAppointments([appointmentId]);
      if (existing && existing.status !== 'needs_review') return this.present(existing);
      const appointment = await this.repository.appointmentForBilling(appointmentId);
      if (appointment.status !== 'completed') {
        throw AppError.validation('Only completed appointments can be invoiced.');
      }
      let lines = await this.repository.billableTreatments(appointmentId, settings.taxRateBp);
      if (lines.length === 0) {
        const item = await this.repository.serviceByCode(
          CONSULT_CODE[appointment.type] ?? 'CONSULT',
        );
        if (!item) throw AppError.validation('Add a consultation fee to the price list first.');
        lines = [
          {
            treatmentId: null,
            description: item.name,
            quantity: 1,
            unitPriceCents: item.unitPriceCents,
            taxRateBp: item.taxRateBp,
          },
        ];
      }
      // The placeholder is replaced by a real invoice rather than edited into one.
      if (existing) await this.repository.setStatus(existing.id, 'void');

      const totals = invoiceTotals(lines);
      const dueDate = addDays(today, settings.invoiceDueDays);
      const row = await this.repository.insert({
        number: await this.repository.nextNumber(),
        ownerId: appointment.ownerId,
        appointmentId,
        status: invoiceStatusFor({ totalCents: totals.totalCents, paidCents: 0, dueDate, today }),
        currency: settings.currency,
        ...totals,
        issuedOn: today,
        dueDate,
      });
      await this.repository.insertLines(
        row.id,
        lines.map((l) => ({ ...l, totalCents: lineSubtotal(l) })),
      );
      await this.audit.record('create', 'invoice', row.id, {
        number: row.number,
        totalCents: row.totalCents,
      });
      if (row.status !== 'paid') await this.tellOwner(row, 'invoice_issued');
      return this.present(row);
    });
  }

  /** The job gave up: leave a visible placeholder so the visit is not silently unbilled. */
  async markForReview(appointmentId: string): Promise<void> {
    const { today } = await this.today();
    await this.db.transaction(async () => {
      const [existing] = await this.repository.byAppointments([appointmentId]);
      if (existing) return;
      const appointment = await this.repository.appointmentForBilling(appointmentId);
      await this.repository.insert({
        number: await this.repository.nextNumber(),
        ownerId: appointment.ownerId,
        appointmentId,
        status: 'needs_review',
        currency: 'AUD',
        subtotalCents: 0,
        taxCents: 0,
        totalCents: 0,
        issuedOn: today,
        dueDate: today,
      });
    });
  }

  private async tellOwner(
    row: InvoiceRow,
    type: 'invoice_issued' | 'payment_received',
    paidCents = 0,
    key = '',
  ): Promise<void> {
    const owner = await this.patients.owner(row.ownerId);
    const money = (c: number) => formatMoney(c, row.currency);
    await createNotifications(this.db, this.queue, [
      {
        userId: owner.userId,
        type,
        title:
          type === 'invoice_issued'
            ? `Invoice ${row.number}`
            : `Payment received for ${row.number}`,
        body:
          type === 'invoice_issued'
            ? `Invoice ${row.number} for ${money(row.totalCents)} is ready. It is due on ${row.dueDate}.`
            : `We received ${money(paidCents)}. ${
                row.totalCents > row.paidCents
                  ? `${money(row.totalCents - row.paidCents)} is still owing.`
                  : 'This invoice is now paid in full.'
              }`,
        link: `/invoices/${row.id}`,
        dedupeKey: `${type}:${row.id}${key}`,
      },
    ]);
  }

  recordPayment(invoiceId: string, input: PaymentInput): Promise<Invoice> {
    return this.applyPayment(invoiceId, input, requestContext.user?.userId ?? null);
  }

  private async applyPayment(
    invoiceId: string,
    input: PaymentInput,
    recordedBy: string | null,
  ): Promise<Invoice> {
    const { today } = await this.today();
    return this.db.transaction(async () => {
      // The lock serialises two tills taking money for the same invoice.
      const invoice = await this.repository.lock(invoiceId);
      const isRefund = input.kind === 'refund';
      const payment = await this.repository.insertPayment({
        invoiceId,
        amountCents: isRefund ? -input.amountCents : input.amountCents,
        method: input.method,
        kind: input.kind,
        reference: input.reference,
        idempotencyKey: input.idempotencyKey,
        recordedBy,
      });
      if (!payment) return this.present(await this.repository.find(invoiceId));

      if (isRefund && input.amountCents > invoice.paidCents) {
        throw AppError.validation('A refund cannot be more than has been paid.', 'amountCents');
      }
      if (!isRefund && !OPEN.includes(invoice.status)) {
        throw AppError.validation('This invoice is not open for payment.', 'amountCents');
      }
      const balance = invoice.totalCents - invoice.paidCents;
      if (!isRefund && input.amountCents > balance) {
        throw AppError.validation(
          `The balance is ${formatMoney(balance, invoice.currency)}.`,
          'amountCents',
        );
      }
      const paidCents = await this.repository.paidTotal(invoiceId);
      const status = invoiceStatusFor({
        totalCents: invoice.totalCents,
        paidCents,
        dueDate: invoice.dueDate,
        today,
      });
      const after = await this.repository.setPaid(invoiceId, paidCents, status);
      await this.audit.record(isRefund ? 'refund' : 'payment', 'invoice', invoiceId, {
        amountCents: input.amountCents,
        method: input.method,
      });
      if (!isRefund)
        await this.tellOwner(after, 'payment_received', input.amountCents, `:${payment.id}`);
      return this.present(after);
    });
  }

  async createPlan(input: PaymentPlanInput): Promise<Invoice> {
    return this.db.transaction(async () => {
      const invoice = await this.repository.lock(input.invoiceId);
      const balance = invoice.totalCents - invoice.paidCents;
      if (!OPEN.includes(invoice.status) || balance < input.instalments) {
        throw AppError.validation('This invoice has no balance to spread over a plan.');
      }
      const rows = splitEvenly(balance, input.instalments).map((amountCents, n) => ({
        amountCents,
        dueDate: addDays(input.firstDueDate, n * input.intervalWeeks * 7),
      }));
      await this.repository.replacePlan(invoice.id, rows);
      const last = rows.at(-1);
      // With a plan agreed, the invoice is only overdue after the final instalment.
      if (last && last.dueDate > invoice.dueDate)
        await this.repository.setDueDate(invoice.id, last.dueDate);
      await this.audit.record('create', 'payment_plan', invoice.id, {
        instalments: input.instalments,
      });
      return this.present(await this.repository.find(invoice.id));
    });
  }

  async void(id: string): Promise<Invoice> {
    return this.db.transaction(async () => {
      const invoice = await this.repository.lock(id);
      if (invoice.paidCents > 0)
        throw AppError.validation('Refund the payments on this invoice before voiding it.');
      if (invoice.status === 'void') return this.present(invoice);
      const after = await this.repository.setStatus(id, 'void');
      await this.audit.record('void', 'invoice', id, { number: invoice.number });
      return this.present(after);
    });
  }

  async summary() {
    const { today, timezone } = await this.today();
    return this.repository.summary(today, timezone);
  }

  services(includeInactive: boolean) {
    return this.repository.services(includeInactive);
  }

  async saveService(input: ServiceItemInput) {
    return this.db.transaction(async () => {
      const item = await this.repository.saveService(input);
      await this.audit.record('update', 'service_item', item.id, {
        code: item.code,
        unitPriceCents: item.unitPriceCents,
      });
      return item;
    });
  }

  reconciliations(limit: number) {
    return this.repository.reconciliations(Math.min(Math.max(limit, 1), 90));
  }

  private async document(invoice: InvoiceRow): Promise<Buffer> {
    const clinic = await this.tenancy.current();
    const owner = await this.patients.owner(invoice.ownerId);
    const [lines = []] = await this.repository.linesByInvoices([invoice.id]);
    const patient = invoice.appointmentId
      ? await this.repository.patientNameForAppointment(invoice.appointmentId)
      : null;
    return invoicePdf({
      clinic: {
        name: clinic.name,
        address: clinic.address,
        phone: clinic.phone,
        colour: (clinic.branding as { primaryColour?: string }).primaryColour ?? '#0f6b5c',
      },
      number: invoice.number,
      ownerName: owner.fullName,
      patientName: patient?.name ?? null,
      issuedOn: invoice.issuedOn,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      lines,
      subtotalCents: invoice.subtotalCents,
      taxCents: invoice.taxCents,
      totalCents: invoice.totalCents,
      paidCents: invoice.paidCents,
    });
  }

  async pdfUrl(id: string): Promise<string> {
    const invoice = await this.repository.find(id);
    const key = `${this.db.tenantId}/invoices/${invoice.id}.pdf`;
    await this.storage.write(key, await this.document(invoice), 'application/pdf');
    return this.storage.signDownload(key, `${invoice.number}.pdf`, 'application/pdf');
  }

  async checkout(invoiceId: string, returnUrl: string): Promise<string> {
    const invoice = await this.repository.find(invoiceId);
    const balance = invoice.totalCents - invoice.paidCents;
    if (!OPEN.includes(invoice.status) || balance <= 0)
      throw AppError.validation('There is nothing to pay on this invoice.');
    const { url } = await this.gateway.createCheckout({
      tenantId: this.db.tenantId,
      invoiceId,
      invoiceNumber: invoice.number,
      amountCents: balance,
      currency: invoice.currency,
      returnUrl,
    });
    return url;
  }

  /**
   * Applies a verified provider event. The payment's own idempotency key makes redelivery safe, so the
   * event is claimed last: a crash in between leads to a retry, never to a lost payment.
   */
  async applyProviderEvent(provider: string, event: PaymentEvent): Promise<boolean> {
    await this.db.asTenant(event.tenantId, async () => {
      try {
        await this.applyPayment(
          event.invoiceId,
          {
            amountCents: event.amountCents,
            method: 'online',
            kind: 'payment',
            reference: event.reference,
            idempotencyKey: `${provider}-${event.id}`,
          },
          null,
        );
      } catch (error) {
        // The money has already moved, for example when someone paid twice in two tabs. Retrying
        // cannot help, so a person has to refund or reallocate it.
        if (!(error instanceof AppError)) throw error;
        await notifyAdmins(this.db, this.queue, {
          type: 'job_failed',
          title: 'An online payment needs attention',
          body: `${formatMoney(event.amountCents)} was received (${event.reference}) but could not be applied to its invoice.`,
          link: `/billing/${event.invoiceId}`,
          dedupeKey: `payment-unapplied:${event.id}`,
        });
      }
    });
    return this.repository.privilegedClaimEvent(provider, event.id);
  }

  static isOpen(status: InvoiceStatus | string): boolean {
    return OPEN.includes(status);
  }
}
