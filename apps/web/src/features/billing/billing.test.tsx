import {
  BillingSummaryDocument,
  CreatePaymentPlanDocument,
  GenerateInvoiceDocument,
  InvoiceDocument,
  InvoicePdfUrlDocument,
  InvoicesDocument,
  ReconciliationReportsDocument,
  RecordPaymentDocument,
  VoidInvoiceDocument,
} from '@vetos/graphql-schema';
import {
  connection,
  invoiceFixture,
  mockFailure,
  mockOperation,
} from '@vetos/graphql-schema/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { address, visit } from '../../../test/navigation';
import { renderScreen } from '../../../test/render';
import { server } from '../../../test/server';
import { BillingScreen } from './billing-screen';
import { InvoiceScreen } from './invoice-screen';
import { ReconciliationScreen } from './reconciliation-screen';

const summary = (needsReviewCount = 0) => ({
  billingSummary: {
    outstandingCents: 30_000,
    overdueCents: 11_000,
    overdueCount: 1,
    collectedTodayCents: 5_000,
    needsReviewCount,
  },
});

describe('invoice list', () => {
  it('opens on unpaid invoices, filters and searches', async () => {
    visit('/billing');
    const seen: any[] = [];
    server.use(
      mockOperation(BillingSummaryDocument, () => summary(2)),
      mockOperation(InvoicesDocument, (v) => {
        seen.push(v);
        return { invoices: connection([invoiceFixture({ status: 'overdue' })]) };
      }),
    );
    renderScreen(<BillingScreen />);
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument();
    expect(seen[0].filters.status).toEqual(['issued', 'partially_paid', 'overdue']);
    expect(
      await screen.findByText('2 visits could not be invoiced automatically'),
    ).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'all');
    await waitFor(() => expect(seen.at(-1).filters).toEqual({ search: '' }));
    await userEvent.type(screen.getByRole('searchbox'), 'david');
    await waitFor(() => expect(address()).toContain('q=david'));
  });
});

describe('invoice', () => {
  const ID = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';
  let invoice = invoiceFixture({ id: ID });
  beforeEach(() => {
    invoice = invoiceFixture({ id: ID });
    server.use(mockOperation(InvoiceDocument, () => ({ invoice })));
  });

  it('takes a part payment, once, showing the new balance at once', async () => {
    const keys: string[] = [];
    let release: () => void = () => undefined;
    server.use(
      mockOperation(RecordPaymentDocument, async (v) => {
        keys.push(v.input.idempotencyKey);
        await new Promise<void>((r) => (release = r));
        invoice = invoiceFixture({
          id: ID,
          status: 'partially_paid',
          paidCents: 4_000,
          balanceCents: 7_000,
        });
        return { recordPayment: invoice };
      }),
    );
    renderScreen(<InvoiceScreen id={ID} />, 'receptionist');
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = screen.getByRole('dialog', { name: 'Record payment' });
    const amount = within(dialog).getByLabelText('Amount');
    expect(amount).toHaveValue('110.00');
    await userEvent.clear(amount);
    await userEvent.type(amount, '40');
    await userEvent.dblClick(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Partially paid')).toBeInTheDocument();
    release();
    expect(await screen.findByText('Payment recorded.')).toBeInTheDocument();
    expect(new Set(keys).size).toBe(1);
    expect(keys).toHaveLength(1);
  });

  it('rolls back and explains an overpayment', async () => {
    server.use(
      mockFailure(RecordPaymentDocument, {
        message: 'x',
        code: 'VALIDATION_ERROR',
        validationErrors: [{ field: 'amountCents', message: 'The balance is $110.00.' }],
      }),
    );
    renderScreen(<InvoiceScreen id={ID} />, 'receptionist');
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText('The balance is $110.00.')).toBeInTheDocument();
    expect(screen.getByText('Issued', { selector: 'span' })).toBeInTheDocument();
  });

  it('sets up a plan and lists it', async () => {
    server.use(
      mockOperation(CreatePaymentPlanDocument, () => {
        invoice = invoiceFixture({
          id: ID,
          instalments: [{ id: 'n', sequence: 1, dueDate: '2026-12-14', amountCents: 5_500 }],
        });
        return { createPaymentPlan: invoice };
      }),
    );
    renderScreen(<InvoiceScreen id={ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Set up payment plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    expect(
      await screen.findByRole('heading', { name: 'Payment plan', level: 2 }),
    ).toBeInTheDocument();
    expect((await screen.findAllByText('$55.00')).length).toBeGreaterThan(0);
  });

  it('refunds, voids and downloads', async () => {
    invoice = invoiceFixture({
      id: ID,
      status: 'paid',
      paidCents: 11_000,
      balanceCents: 0,
      payments: [
        {
          id: 'p',
          amountCents: 11_000,
          method: 'card',
          kind: 'payment',
          reference: null,
          receivedAt: '2026-11-21T00:00:00Z',
        },
      ],
    });
    const recorded = vi.fn((_: any) => ({ recordPayment: invoice }));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    server.use(
      mockOperation(RecordPaymentDocument, recorded),
      mockOperation(InvoicePdfUrlDocument, () => ({ invoicePdfUrl: 'https://files/x.pdf' })),
    );
    const { unmount } = renderScreen(<InvoiceScreen id={ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files/x.pdf'));
    vi.unstubAllGlobals();
    expect(screen.queryByRole('button', { name: 'Void invoice' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Refund' }));
    await userEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() =>
      expect(recorded.mock.calls[0]?.[0].input).toMatchObject({
        kind: 'refund',
        amountCents: 11_000,
      }),
    );
    unmount();
    invoice = invoiceFixture({ id: ID });
    server.use(
      mockOperation(VoidInvoiceDocument, () => ({
        voidInvoice: invoiceFixture({ status: 'void' }),
      })),
    );
    renderScreen(<InvoiceScreen id={ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Void invoice' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Void invoice' }),
    );
    expect(await screen.findByText('Invoice voided.')).toBeInTheDocument();
  });

  it('lets someone fix an invoice that could not be created', async () => {
    invoice = invoiceFixture({ id: ID, status: 'needs_review', totalCents: 0, balanceCents: 0 });
    server.use(
      mockOperation(GenerateInvoiceDocument, () => ({
        generateInvoice: invoiceFixture({ number: 'INV-00002' }),
      })),
    );
    renderScreen(<InvoiceScreen id={ID} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Create invoice now' }));
    expect(await screen.findByText('Invoice INV-00002 created.')).toBeInTheDocument();
  });
});

describe('end-of-day reports', () => {
  it('flags what needs checking', async () => {
    const report = {
      invoicedCents: 100,
      collectedCents: 100,
      outstandingCents: 0,
      byMethod: { card: 100 },
      unbilledAppointments: 0,
    };
    server.use(
      mockOperation(ReconciliationReportsDocument, () => ({
        reconciliationReports: [
          { id: '1', businessDate: '2026-11-30', status: 'complete', discrepancies: [], ...report },
          {
            id: '2',
            businessDate: '2026-11-29',
            status: 'complete',
            discrepancies: [{}],
            ...report,
          },
          {
            id: '3',
            businessDate: '2026-11-28',
            status: 'incomplete',
            discrepancies: [],
            ...report,
          },
        ],
      })),
    );
    renderScreen(<ReconciliationScreen />);
    expect(await screen.findByText('Balanced')).toBeInTheDocument();
    expect(screen.getByText('1 to check')).toBeInTheDocument();
    expect(screen.getByText('Incomplete')).toBeInTheDocument();
    expect(screen.getAllByText('Card $1.00')).toHaveLength(3);
  });
});
