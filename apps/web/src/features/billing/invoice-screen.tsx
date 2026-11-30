'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  type InvoiceDetailFragment,
  BillingSummaryDocument,
  CreatePaymentPlanDocument,
  GenerateInvoiceDocument,
  InvoiceDocument,
  InvoicePdfUrlDocument,
  InvoicesDocument,
  RecordPaymentDocument,
  VoidInvoiceDocument,
} from '@vetos/graphql-schema';
import {
  patchQueries,
  useGqlMutation,
  useGqlQuery,
  useMutationForm,
} from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  Input,
  InvoiceStatusBadge,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import {
  PAYMENT_METHODS,
  addDays,
  formatDate,
  formatDateTime,
  formatMoney,
  invoiceStatusFor,
  localDate,
  titleCase,
} from '@vetos/utils';
import { paymentPlanSchema, paymentSchema } from '@vetos/validators';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { BackLink, QueryBoundary, TextLink, errorMessage } from '@/components/common';
import { MoneyInput } from '@/features/patients/visit-screen';

const REFRESH = [InvoiceDocument, InvoicesDocument, BillingSummaryDocument];

export function InvoiceScreen({ id }: { id: string }) {
  const query = useGqlQuery(InvoiceDocument, { id });
  return (
    <QueryBoundary query={query}>{({ invoice }) => <Invoice invoice={invoice} />}</QueryBoundary>
  );
}

function Invoice({ invoice: i }: { invoice: InvoiceDetailFragment }) {
  const { timezone } = useSession();
  const can = useCan();
  const toast = useToast();
  const [dialog, setDialog] = useState<'payment' | 'refund' | 'plan' | 'void' | null>(null);
  const money = (c: number) => formatMoney(c, i.currency);
  const open = ['issued', 'partially_paid', 'overdue'].includes(i.status);

  const pdf = useGqlMutation(InvoicePdfUrlDocument, {
    onSuccess: ({ invoicePdfUrl }) => window.location.assign(invoicePdfUrl),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const voidInvoice = useGqlMutation(VoidInvoiceDocument, {
    invalidates: REFRESH,
    onSuccess: () => {
      toast.success('Invoice voided.');
      setDialog(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setDialog(null);
    },
  });
  const regenerate = useGqlMutation(GenerateInvoiceDocument, {
    invalidates: REFRESH,
    onSuccess: ({ generateInvoice }) => toast.success(`Invoice ${generateInvoice.number} created.`),
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title={i.number}
        back={<BackLink href="/billing">Billing</BackLink>}
        description={<InvoiceStatusBadge status={i.status} />}
        actions={
          <>
            <Button
              variant="secondary"
              loading={pdf.isPending}
              icon={<Download aria-hidden className="size-5" />}
              onClick={() => pdf.mutate({ id: i.id })}
            >
              Download PDF
            </Button>
            {open && can('payments:write') && (
              <Button onClick={() => setDialog('payment')}>Record payment</Button>
            )}
          </>
        }
      />
      {i.status === 'needs_review' && i.appointmentId && (
        <Alert
          tone="warn"
          className="mb-6"
          title="This invoice could not be created automatically"
          action={
            can('billing:write') && (
              <Button
                size="sm"
                loading={regenerate.isPending}
                onClick={() => regenerate.mutate({ appointmentId: i.appointmentId ?? '' })}
              >
                Create invoice now
              </Button>
            )
          }
        >
          Check the visit notes first.{' '}
          <TextLink href={`/calendar/appointment/${i.appointmentId}`}>Open the visit</TextLink>
        </Alert>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <section>
            <h2 className="mb-3 text-xl font-semibold">Items</h2>
            <DataTable
              caption="Invoice items"
              rows={i.items}
              rowKey={(l) => l.id}
              columns={[
                { id: 'description', header: 'Description', cell: (l) => l.description },
                { id: 'quantity', header: 'Quantity', align: 'right', cell: (l) => l.quantity },
                {
                  id: 'price',
                  header: 'Unit price',
                  align: 'right',
                  cell: (l) => money(l.unitPriceCents),
                },
                { id: 'total', header: 'Amount', align: 'right', cell: (l) => money(l.totalCents) },
              ]}
            />
          </section>
          <section>
            <h2 className="mb-3 text-xl font-semibold">Payments</h2>
            <DataTable
              caption="Payments"
              rows={i.payments}
              rowKey={(p) => p.id}
              empty={<p className="p-5 text-ink-2">No payments yet.</p>}
              columns={[
                {
                  id: 'date',
                  header: 'Received',
                  cell: (p) => formatDateTime(p.receivedAt, timezone),
                },
                { id: 'method', header: 'Method', cell: (p) => titleCase(p.method) },
                { id: 'kind', header: 'Kind', cell: (p) => titleCase(p.kind) },
                {
                  id: 'amount',
                  header: 'Amount',
                  align: 'right',
                  cell: (p) => money(p.amountCents),
                },
              ]}
            />
          </section>
          {i.instalments.length > 0 && (
            <section>
              <h2 className="mb-3 text-xl font-semibold">Payment plan</h2>
              <DataTable
                caption="Payment plan"
                rows={i.instalments}
                rowKey={(p) => p.id}
                columns={[
                  { id: 'n', header: 'Instalment', cell: (p) => p.sequence },
                  { id: 'due', header: 'Due', cell: (p) => formatDate(p.dueDate) },
                  {
                    id: 'amount',
                    header: 'Amount',
                    align: 'right',
                    cell: (p) => money(p.amountCents),
                  },
                ]}
              />
            </section>
          )}
        </div>
        <aside className="flex flex-col gap-4">
          <Card>
            <DescriptionList
              items={[
                { term: 'Owner', value: i.owner?.fullName ?? '' },
                { term: 'Issued', value: formatDate(i.issuedOn) },
                { term: 'Due', value: formatDate(i.dueDate) },
                { term: 'Subtotal', value: money(i.subtotalCents) },
                { term: 'GST', value: money(i.taxCents) },
                { term: 'Total', value: <strong>{money(i.totalCents)}</strong> },
                { term: 'Paid', value: money(i.paidCents) },
                { term: 'Owing', value: <strong>{money(i.balanceCents)}</strong> },
              ]}
            />
          </Card>
          {can('payments:write') && (
            <div className="flex flex-wrap gap-2">
              {open && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('plan')}>
                  Set up payment plan
                </Button>
              )}
              {i.paidCents > 0 && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('refund')}>
                  Refund
                </Button>
              )}
              {i.paidCents === 0 && i.status !== 'void' && can('billing:write') && (
                <Button variant="danger" size="sm" onClick={() => setDialog('void')}>
                  Void invoice
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>
      {(dialog === 'payment' || dialog === 'refund') && (
        <PaymentDialog invoice={i} refund={dialog === 'refund'} onClose={() => setDialog(null)} />
      )}
      {dialog === 'plan' && <PlanDialog invoice={i} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'void'}
        onClose={() => setDialog(null)}
        title={`Void ${i.number}?`}
        message="The owner will no longer owe this amount. The invoice stays in the audit trail."
        confirmLabel="Void invoice"
        loading={voidInvoice.isPending}
        onConfirm={() => voidInvoice.mutate({ id: i.id })}
      />
    </>
  );
}

function PaymentDialog({
  invoice: i,
  refund,
  onClose,
}: {
  invoice: InvoiceDetailFragment;
  refund: boolean;
  onClose: () => void;
}) {
  const { timezone } = useSession();
  const toast = useToast();
  // One key per opened dialog: a double click or a retried request records one payment.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const f = useMutationForm({
    schema: paymentSchema,
    defaults: {
      amountCents: refund ? i.paidCents : i.balanceCents,
      method: 'card',
      kind: refund ? 'refund' : 'payment',
      reference: '',
      idempotencyKey,
    },
    document: RecordPaymentDocument,
    variables: (input) => ({ invoiceId: i.id, input }),
    invalidates: REFRESH,
    optimistic: (client, { input }) =>
      patchQueries(client, InvoiceDocument, (d) => {
        if (d.invoice.id !== i.id) return d;
        const paidCents = d.invoice.paidCents + (refund ? -input.amountCents : input.amountCents);
        const balanceCents = d.invoice.totalCents - paidCents;
        if (paidCents < 0 || balanceCents < 0) return d;
        const status = invoiceStatusFor({
          totalCents: d.invoice.totalCents,
          paidCents,
          dueDate: d.invoice.dueDate,
          today: localDate(new Date(), timezone),
        });
        return { invoice: { ...d.invoice, paidCents, balanceCents, status } };
      }),
    onDone: () => {
      toast.success(refund ? 'Refund recorded.' : 'Payment recorded.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={refund ? 'Refund' : 'Record payment'}
      footer={
        <Button type="submit" form="payment" loading={f.pending}>
          {refund ? 'Record refund' : 'Record payment'}
        </Button>
      }
    >
      <form id="payment" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <MoneyInput
          label="Amount"
          hint={
            refund
              ? `${formatMoney(i.paidCents, i.currency)} has been paid`
              : `${formatMoney(i.balanceCents, i.currency)} is owing. Enter less for a part payment.`
          }
          cents={f.form.watch('amountCents')}
          onChange={(c) => f.form.setValue('amountCents', c)}
          error={f.error('amountCents')}
        />
        <Select
          label="Method"
          {...f.form.register('method')}
          options={PAYMENT_METHODS.filter((m) => m !== 'online').map((m) => ({
            value: m,
            label: m === 'eftpos' ? 'EFTPOS' : titleCase(m),
          }))}
        />
        {!refund && (
          <Select
            label="Kind"
            {...f.form.register('kind')}
            options={[
              { value: 'payment', label: 'Payment' },
              { value: 'deposit', label: 'Deposit' },
            ]}
          />
        )}
        <Input
          label="Reference"
          optional
          {...f.form.register('reference')}
          error={f.error('reference')}
        />
      </form>
    </Modal>
  );
}

function PlanDialog({
  invoice: i,
  onClose,
}: {
  invoice: InvoiceDetailFragment;
  onClose: () => void;
}) {
  const { timezone } = useSession();
  const toast = useToast();
  const f = useMutationForm({
    schema: paymentPlanSchema,
    defaults: {
      invoiceId: i.id,
      instalments: 3,
      firstDueDate: addDays(localDate(new Date(), timezone), 14),
      intervalWeeks: 2,
    },
    document: CreatePaymentPlanDocument,
    variables: (input) => ({ input }),
    invalidates: REFRESH,
    onDone: () => {
      toast.success('Payment plan saved.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Payment plan"
      description={`Spreads ${formatMoney(i.balanceCents, i.currency)} evenly.`}
      footer={
        <Button type="submit" form="plan" loading={f.pending}>
          Save plan
        </Button>
      }
    >
      <form id="plan" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Input
          label="Instalments"
          type="number"
          min={2}
          max={12}
          {...f.form.register('instalments', { valueAsNumber: true })}
          error={f.error('instalments')}
        />
        <Input
          label="First due date"
          type="date"
          {...f.form.register('firstDueDate')}
          error={f.error('firstDueDate')}
        />
        <Input
          label="Weeks between instalments"
          type="number"
          min={1}
          max={8}
          {...f.form.register('intervalWeeks', { valueAsNumber: true })}
          error={f.error('intervalWeeks')}
        />
      </form>
    </Modal>
  );
}
