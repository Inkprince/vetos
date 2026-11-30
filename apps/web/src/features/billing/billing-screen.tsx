'use client';
import { useCan } from '@vetos/auth/react';
import {
  type InvoiceStatus,
  BillingSummaryDocument,
  InvoicesDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Alert,
  DataTable,
  EmptyState,
  Input,
  InvoiceStatusBadge,
  PageHeader,
  Select,
  StatTile,
  buttonClass,
} from '@vetos/ui';
import { INVOICE_STATUSES, formatDate, formatMoney, titleCase } from '@vetos/utils';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  QueryBoundary,
  TextLink,
  useCursorPaging,
  useDebounced,
  useUrlState,
} from '@/components/common';

const FILTERS: Record<string, InvoiceStatus[]> = {
  open: ['issued', 'partially_paid', 'overdue'],
  ...Object.fromEntries(INVOICE_STATUSES.map((s) => [s, [s]])),
};

export function BillingScreen() {
  const can = useCan();
  const url = useUrlState();
  const { set } = url;
  const [text, setText] = useState(url.get('q') ?? '');
  const search = useDebounced(text.trim());
  const current = url.get('q') ?? '';
  useEffect(() => {
    if (search !== current) set({ q: search, after: null, before: null });
  }, [search, current, set]);

  const filter = url.get('status') ?? 'open';
  const status = filter === 'all' ? undefined : FILTERS[filter];
  const paging = useCursorPaging();
  const summary = useGqlQuery(BillingSummaryDocument, {});
  const query = useGqlQuery(
    InvoicesDocument,
    { filters: { search, ...(status ? { status } : {}) }, pagination: paging.pagination },
    { keepPrevious: true },
  );
  const s = summary.data?.billingSummary;

  return (
    <>
      <PageHeader
        title="Billing"
        actions={
          can('reports:read') && (
            <Link href="/billing/reconciliation" className={buttonClass('secondary')}>
              End-of-day reports
            </Link>
          )
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatTile label="Outstanding" value={s ? formatMoney(s.outstandingCents) : '…'} />
        <StatTile
          label="Overdue"
          value={s ? formatMoney(s.overdueCents) : '…'}
          {...(s?.overdueCount
            ? { detail: `${s.overdueCount} invoices`, tone: 'bad' as const }
            : {})}
        />
        <StatTile label="Collected today" value={s ? formatMoney(s.collectedTodayCents) : '…'} />
      </div>
      {s && s.needsReviewCount > 0 && (
        <Alert
          tone="warn"
          className="mb-6"
          title={`${s.needsReviewCount} ${s.needsReviewCount === 1 ? 'visit' : 'visits'} could not be invoiced automatically`}
        >
          <TextLink href="/billing?status=needs_review">Review them</TextLink>
        </Alert>
      )}
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <Input
          label="Search invoices"
          hint="Number or owner"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-72"
        />
        <Select
          label="Status"
          value={filter}
          onChange={(e) =>
            set({
              status: e.target.value === 'open' ? null : e.target.value,
              after: null,
              before: null,
            })
          }
          options={[
            { value: 'open', label: 'Unpaid' },
            { value: 'all', label: 'All' },
            ...INVOICE_STATUSES.filter((x) => x !== 'draft').map((x) => ({
              value: x,
              label: titleCase(x),
            })),
          ]}
          className="mb-6.5 w-48"
        />
      </div>
      <QueryBoundary query={query}>
        {({ invoices }) => (
          <DataTable
            caption="Invoices"
            rows={invoices.edges.map((e) => e.node)}
            rowKey={(i) => i.id}
            pagination={paging.controls(invoices.pageInfo, invoices.totalCount)}
            empty={<EmptyState title="No invoices match">Try another status or search.</EmptyState>}
            columns={[
              {
                id: 'number',
                header: 'Invoice',
                sortValue: (i) => i.number,
                cell: (i) => <TextLink href={`/billing/${i.id}`}>{i.number}</TextLink>,
              },
              {
                id: 'owner',
                header: 'Owner',
                sortValue: (i) => i.owner?.fullName ?? null,
                cell: (i) => i.owner?.fullName ?? '',
              },
              {
                id: 'issued',
                header: 'Issued',
                sortValue: (i) => i.issuedOn,
                cell: (i) => formatDate(i.issuedOn),
                hideOnMobile: true,
              },
              {
                id: 'due',
                header: 'Due',
                sortValue: (i) => i.dueDate,
                cell: (i) => formatDate(i.dueDate),
              },
              {
                id: 'total',
                header: 'Total',
                align: 'right',
                sortValue: (i) => i.totalCents,
                cell: (i) => formatMoney(i.totalCents, i.currency),
              },
              {
                id: 'balance',
                header: 'Owing',
                align: 'right',
                sortValue: (i) => i.balanceCents,
                cell: (i) => formatMoney(i.balanceCents, i.currency),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (i) => <InvoiceStatusBadge status={i.status} />,
              },
            ]}
          />
        )}
      </QueryBoundary>
    </>
  );
}
