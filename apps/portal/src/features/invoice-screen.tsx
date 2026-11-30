'use client';
import { useSession } from '@vetos/auth/react';
import {
  type MyInvoiceQuery,
  MyInvoiceDocument,
  MyInvoicePdfDocument,
  PayMyInvoiceDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Card,
  DataTable,
  DescriptionList,
  InvoiceStatusBadge,
  PageHeader,
  useToast,
} from '@vetos/ui';
import { formatDate, formatDateTime, formatMoney, titleCase } from '@vetos/utils';
import { useSearchParams } from 'next/navigation';
import { BackLink, QueryBoundary, errorMessage } from '@/components/common';

export function InvoiceScreen({ id }: { id: string }) {
  const justPaid = useSearchParams().get('paid') === '1';
  // The provider confirms by webhook, usually within a few seconds of the owner coming back.
  const query = useGqlQuery(
    MyInvoiceDocument,
    { id },
    { refetchInterval: justPaid ? 3_000 : false },
  );
  return (
    <QueryBoundary query={query}>
      {({ myInvoice }) => <Invoice invoice={myInvoice} justPaid={justPaid} />}
    </QueryBoundary>
  );
}

function Invoice({
  invoice: i,
  justPaid,
}: {
  invoice: MyInvoiceQuery['myInvoice'];
  justPaid: boolean;
}) {
  const { timezone } = useSession();
  const toast = useToast();
  const money = (c: number) => formatMoney(c, i.currency);
  const onError = (e: Error) => toast.error(errorMessage(e));
  const pay = useGqlMutation(PayMyInvoiceDocument, {
    onSuccess: ({ payMyInvoice }) => window.location.assign(payMyInvoice),
    onError,
  });
  const pdf = useGqlMutation(MyInvoicePdfDocument, {
    onSuccess: ({ myInvoicePdf }) => window.location.assign(myInvoicePdf),
    onError,
  });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title={i.number}
        back={<BackLink href="/invoices">Invoices</BackLink>}
        description={<InvoiceStatusBadge status={i.status} />}
        actions={
          <>
            <Button
              variant="secondary"
              loading={pdf.isPending}
              onClick={() => pdf.mutate({ id: i.id })}
            >
              Download PDF
            </Button>
            {i.balanceCents > 0 && !justPaid && (
              <Button loading={pay.isPending} onClick={() => pay.mutate({ id: i.id })}>
                Pay {money(i.balanceCents)}
              </Button>
            )}
          </>
        }
      />
      {justPaid && (
        <Alert
          tone={i.balanceCents > 0 ? 'info' : 'good'}
          className="mb-6"
          title={i.balanceCents > 0 ? 'Confirming your payment' : 'Paid, thank you'}
        >
          {i.balanceCents > 0
            ? 'This usually takes a few seconds.'
            : 'A receipt is on its way by email.'}
        </Alert>
      )}
      <DataTable
        caption="Items"
        className="mb-6"
        rows={i.items}
        rowKey={(l) => l.id}
        columns={[
          { id: 'description', header: 'Description', cell: (l) => l.description },
          { id: 'quantity', header: 'Quantity', align: 'right', cell: (l) => l.quantity },
          { id: 'amount', header: 'Amount', align: 'right', cell: (l) => money(l.totalCents) },
        ]}
      />
      <Card className="mb-6">
        <DescriptionList
          items={[
            { term: 'Issued', value: formatDate(i.issuedOn) },
            { term: 'Due', value: formatDate(i.dueDate) },
            { term: 'Subtotal', value: money(i.subtotalCents) },
            { term: 'GST', value: money(i.taxCents) },
            { term: 'Total', value: <strong>{money(i.totalCents)}</strong> },
            { term: 'Paid', value: money(i.paidCents) },
            { term: 'To pay', value: <strong>{money(i.balanceCents)}</strong> },
          ]}
        />
      </Card>
      {i.instalments.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-3 text-xl font-semibold">Payment plan</h2>
          <ul className="list-disc pl-5">
            {i.instalments.map((x) => (
              <li key={x.id}>
                {money(x.amountCents)} by {formatDate(x.dueDate)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {i.payments.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-semibold">Payments</h2>
          <ul className="list-disc pl-5">
            {i.payments.map((p) => (
              <li key={p.id}>
                {money(p.amountCents)}, {titleCase(p.method).toLowerCase()},{' '}
                {formatDateTime(p.receivedAt, timezone)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
