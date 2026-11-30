import { Injectable } from '@nestjs/common';
import type { InvoiceStatus, PageArgs } from '@vetos/utils';
import type { ServiceItemInput } from '@vetos/validators';
import { Repository } from '../../common/repository';
import type {
  BillingSummary,
  Invoice,
  InvoiceFilterInput,
  InvoiceLineItem,
  Payment,
  PaymentPlanInstalment,
  ReconciliationReport,
  ServiceItem,
} from './billing.types';

export type InvoiceRow = Omit<Invoice, 'balanceCents'>;

export interface BillableLine {
  treatmentId: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  taxRateBp: number;
}

const INVOICE = `i.id, i.number, i.owner_id, i.appointment_id, i.status, i.currency, i.subtotal_cents, i.tax_cents,
  i.total_cents, i.paid_cents, i.issued_on, i.due_date, i.paid_at`;
const LINE = 'id, invoice_id, description, quantity, unit_price_cents, tax_rate_bp, total_cents';
const PAYMENT = 'id, invoice_id, amount_cents, method, kind, reference, received_at';
const SERVICE = 'id, tenant_id, code, name, category, unit_price_cents, tax_rate_bp, active';

@Injectable()
export class BillingRepository extends Repository {
  list(f: InvoiceFilterInput, page: PageArgs) {
    const where = ['i.deleted_at IS NULL'];
    const params: (string | string[])[] = [];
    if (f.status?.length) where.push(`i.status = ANY($${params.push(f.status)}::text[])`);
    if (f.ownerId) where.push(`i.owner_id = $${params.push(f.ownerId)}::uuid`);
    if (f.search?.trim()) {
      const n = params.push(f.search.trim().replace(/[\\%_]/g, '\\$&'));
      where.push(`(i.number ILIKE '%' || $${n} || '%' OR EXISTS (SELECT 1 FROM owners o JOIN users u ON u.id = o.user_id
        WHERE o.id = i.owner_id AND u.full_name ILIKE '%' || $${n} || '%'))`);
    }
    return this.page<InvoiceRow>(
      {
        select: INVOICE,
        from: 'invoices i',
        where,
        params,
        sort: { expression: 'i.issued_on', cast: 'date', direction: 'DESC' },
        idColumn: 'i.id',
      },
      page,
    );
  }

  find(id: string): Promise<InvoiceRow> {
    return this.required(
      'Invoice',
      `SELECT ${INVOICE} FROM invoices i WHERE i.id = $1 AND i.deleted_at IS NULL`,
      [id],
    );
  }

  lock(id: string): Promise<InvoiceRow> {
    return this.required(
      'Invoice',
      `SELECT ${INVOICE} FROM invoices i WHERE i.id = $1 AND i.deleted_at IS NULL FOR UPDATE`,
      [id],
    );
  }

  byAppointments(ids: readonly string[]): Promise<(InvoiceRow | null)[]> {
    return this.groupedBy<InvoiceRow>(
      ids,
      `SELECT ${INVOICE} FROM invoices i WHERE i.appointment_id = ANY($1::uuid[]) AND i.status <> 'void' AND i.deleted_at IS NULL`,
      'appointmentId',
    ).then((groups) => groups.map((g) => g[0] ?? null));
  }

  byOwner(ownerId: string): Promise<InvoiceRow[]> {
    return this.many(
      `SELECT ${INVOICE} FROM invoices i WHERE i.owner_id = $1 AND i.deleted_at IS NULL
         AND i.status NOT IN ('draft', 'needs_review', 'void') ORDER BY i.issued_on DESC, i.id LIMIT 200`,
      [ownerId],
    );
  }

  linesByInvoices(ids: readonly string[]) {
    return this.groupedBy<InvoiceLineItem>(
      ids,
      `SELECT ${LINE} FROM invoice_line_items WHERE invoice_id = ANY($1::uuid[]) ORDER BY position, id`,
      'invoiceId',
    );
  }

  paymentsByInvoices(ids: readonly string[]) {
    return this.groupedBy<Payment>(
      ids,
      `SELECT ${PAYMENT} FROM payments WHERE invoice_id = ANY($1::uuid[]) ORDER BY received_at, id`,
      'invoiceId',
    );
  }

  planByInvoices(ids: readonly string[]) {
    return this.groupedBy<PaymentPlanInstalment>(
      ids,
      `SELECT id, invoice_id, sequence, due_date, amount_cents FROM payment_plan_instalments
       WHERE invoice_id = ANY($1::uuid[]) ORDER BY sequence`,
      'invoiceId',
    );
  }

  appointmentForBilling(id: string) {
    return this.required<{ ownerId: string; status: string; type: string }>(
      'Appointment',
      `SELECT p.owner_id, a.status, a.type FROM appointments a
       JOIN patients p ON p.id = a.patient_id AND p.tenant_id = a.tenant_id
       WHERE a.id = $1 AND a.deleted_at IS NULL`,
      [id],
    );
  }

  billableTreatments(appointmentId: string, defaultTaxBp: number): Promise<BillableLine[]> {
    return this.many(
      `SELECT t.id AS treatment_id, t.name AS description, t.quantity, t.cost_cents AS unit_price_cents,
              COALESCE(s.tax_rate_bp, $2) AS tax_rate_bp
       FROM treatments t
       JOIN medical_records r ON r.id = t.record_id AND r.tenant_id = t.tenant_id AND r.deleted_at IS NULL
       LEFT JOIN service_items s ON s.id = t.service_item_id
       WHERE r.appointment_id = $1 ORDER BY t.created_at, t.id`,
      [appointmentId, defaultTaxBp],
    );
  }

  /** The clinic's own price wins over the group's. */
  serviceByCode(code: string): Promise<ServiceItem | null> {
    return this.one(
      `SELECT ${SERVICE} FROM service_items WHERE code = $1 AND active ORDER BY tenant_id NULLS LAST LIMIT 1`,
      [code],
    );
  }

  async nextNumber(): Promise<string> {
    const row = await this.first<{ value: number }>(
      `INSERT INTO tenant_counters (tenant_id, name, value) VALUES ($1, 'invoice', 1)
       ON CONFLICT (tenant_id, name) DO UPDATE SET value = tenant_counters.value + 1 RETURNING value`,
      [this.db.tenantId],
    );
    return `INV-${String(row.value).padStart(5, '0')}`;
  }

  insert(i: {
    number: string;
    ownerId: string;
    appointmentId: string | null;
    status: InvoiceStatus;
    currency: string;
    subtotalCents: number;
    taxCents: number;
    totalCents: number;
    issuedOn: string;
    dueDate: string;
  }): Promise<InvoiceRow> {
    return this.first(
      `INSERT INTO invoices AS i (tenant_id, number, owner_id, appointment_id, status, currency, subtotal_cents, tax_cents,
         total_cents, issued_on, due_date, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CASE WHEN $5 = 'paid' THEN now() END) RETURNING ${INVOICE}`,
      [
        this.db.tenantId,
        i.number,
        i.ownerId,
        i.appointmentId,
        i.status,
        i.currency,
        i.subtotalCents,
        i.taxCents,
        i.totalCents,
        i.issuedOn,
        i.dueDate,
      ],
    );
  }

  async insertLines(
    invoiceId: string,
    lines: readonly (BillableLine & { totalCents: number })[],
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO invoice_line_items (tenant_id, invoice_id, treatment_id, description, quantity, unit_price_cents,
         tax_rate_bp, total_cents, position)
       SELECT $1, $2, l.treatment_id, l.description, l.quantity, l.unit_price, l.tax, l.total, l.position
       FROM unnest($3::uuid[], $4::text[], $5::numeric[], $6::bigint[], $7::int[], $8::bigint[], $9::int[])
         AS l (treatment_id, description, quantity, unit_price, tax, total, position)`,
      [
        this.db.tenantId,
        invoiceId,
        lines.map((l) => l.treatmentId),
        lines.map((l) => l.description),
        lines.map((l) => l.quantity),
        lines.map((l) => l.unitPriceCents),
        lines.map((l) => l.taxRateBp),
        lines.map((l) => l.totalCents),
        lines.map((_, n) => n),
      ],
    );
  }

  /** Returns null when this idempotency key was already recorded. */
  insertPayment(p: {
    invoiceId: string;
    amountCents: number;
    method: string;
    kind: string;
    reference: string | null;
    idempotencyKey: string;
    recordedBy: string | null;
  }): Promise<Payment | null> {
    return this.one(
      `INSERT INTO payments (tenant_id, invoice_id, amount_cents, method, kind, reference, idempotency_key, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, idempotency_key) DO NOTHING RETURNING ${PAYMENT}`,
      [
        this.db.tenantId,
        p.invoiceId,
        p.amountCents,
        p.method,
        p.kind,
        p.reference,
        p.idempotencyKey,
        p.recordedBy,
      ],
    );
  }

  async paidTotal(invoiceId: string): Promise<number> {
    const row = await this.first<{ n: number }>(
      'SELECT COALESCE(sum(amount_cents), 0)::bigint AS n FROM payments WHERE invoice_id = $1',
      [invoiceId],
    );
    return row.n;
  }

  setPaid(id: string, paidCents: number, status: InvoiceStatus): Promise<InvoiceRow> {
    return this.first(
      `UPDATE invoices i SET paid_cents = $2, status = $3,
         paid_at = CASE WHEN $3 = 'paid' THEN COALESCE(paid_at, now()) END
       WHERE i.id = $1 RETURNING ${INVOICE}`,
      [id, paidCents, status],
    );
  }

  setStatus(id: string, status: InvoiceStatus): Promise<InvoiceRow> {
    return this.first(`UPDATE invoices i SET status = $2 WHERE i.id = $1 RETURNING ${INVOICE}`, [
      id,
      status,
    ]);
  }

  async replacePlan(
    invoiceId: string,
    rows: { dueDate: string; amountCents: number }[],
  ): Promise<void> {
    await this.db.query('DELETE FROM payment_plan_instalments WHERE invoice_id = $1', [invoiceId]);
    await this.db.query(
      `INSERT INTO payment_plan_instalments (tenant_id, invoice_id, sequence, due_date, amount_cents)
       SELECT $1, $2, r.n, r.due, r.amount FROM unnest($3::int[], $4::date[], $5::bigint[]) AS r (n, due, amount)`,
      [
        this.db.tenantId,
        invoiceId,
        rows.map((_, n) => n + 1),
        rows.map((r) => r.dueDate),
        rows.map((r) => r.amountCents),
      ],
    );
  }

  async setDueDate(id: string, dueDate: string): Promise<void> {
    await this.db.query('UPDATE invoices SET due_date = $2 WHERE id = $1', [id, dueDate]);
  }

  summary(today: string, timezone: string): Promise<BillingSummary> {
    return this.first(
      `SELECT
         COALESCE(sum(total_cents - paid_cents) FILTER (WHERE status IN ('issued', 'partially_paid', 'overdue')), 0)::bigint AS outstanding_cents,
         COALESCE(sum(total_cents - paid_cents) FILTER (WHERE status = 'overdue'), 0)::bigint AS overdue_cents,
         count(*) FILTER (WHERE status = 'overdue') AS overdue_count,
         count(*) FILTER (WHERE status = 'needs_review') AS needs_review_count,
         (SELECT COALESCE(sum(amount_cents), 0)::bigint FROM payments
           WHERE (received_at AT TIME ZONE $2)::date = $1::date) AS collected_today_cents
       FROM invoices WHERE deleted_at IS NULL`,
      [today, timezone],
    );
  }

  services(includeInactive: boolean): Promise<ServiceItem[]> {
    return this.many(
      `SELECT DISTINCT ON (code) ${SERVICE} FROM service_items WHERE active OR $1 ORDER BY code, tenant_id NULLS LAST`,
      [includeInactive],
    );
  }

  saveService(i: ServiceItemInput): Promise<ServiceItem> {
    return this.first(
      `INSERT INTO service_items (org_id, tenant_id, code, name, category, unit_price_cents, tax_rate_bp, active)
       SELECT t.org_id, t.id, $2, $3, $4, $5, $6, $7 FROM tenants t WHERE t.id = $1
       ON CONFLICT (org_id, COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code)
       DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category, unit_price_cents = EXCLUDED.unit_price_cents,
         tax_rate_bp = EXCLUDED.tax_rate_bp, active = EXCLUDED.active
       RETURNING ${SERVICE}`,
      [this.db.tenantId, i.code, i.name, i.category, i.unitPriceCents, i.taxRateBp, i.active],
    );
  }

  reconciliations(limit: number): Promise<ReconciliationReport[]> {
    return this.many(
      `SELECT id, business_date, status, invoiced_cents, collected_cents, outstanding_cents, by_method,
              unbilled_appointments, discrepancies
       FROM reconciliation_reports ORDER BY business_date DESC LIMIT $1`,
      [limit],
    );
  }

  patientNameForAppointment(id: string) {
    return this.one<{ name: string }>(
      'SELECT p.name FROM appointments a JOIN patients p ON p.id = a.patient_id AND p.tenant_id = a.tenant_id WHERE a.id = $1',
      [id],
    );
  }

  /** First delivery of a provider event wins; a repeat returns false. Runs before a tenant is known. */
  async privilegedClaimEvent(provider: string, eventId: string): Promise<boolean> {
    const row = await this.db.asPrivileged(() =>
      this.one(
        'INSERT INTO webhook_events (provider, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id',
        [provider, eventId],
      ),
    );
    return row !== null;
  }
}
