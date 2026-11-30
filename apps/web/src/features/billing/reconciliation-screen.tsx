'use client';
import { ReconciliationReportsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { Badge, DataTable, EmptyState, PageHeader } from '@vetos/ui';
import { formatDate, formatMoney, titleCase } from '@vetos/utils';
import { BackLink, QueryBoundary } from '@/components/common';

const methods = (byMethod: unknown): string =>
  Object.entries((byMethod ?? {}) as Record<string, number>)
    .map(([k, v]) => `${titleCase(k)} ${formatMoney(v)}`)
    .join(', ');

export function ReconciliationScreen() {
  const query = useGqlQuery(ReconciliationReportsDocument, { limit: 30 });
  return (
    <>
      <PageHeader
        title="End-of-day reports"
        back={<BackLink href="/billing">Billing</BackLink>}
        description="Created automatically after closing time."
      />
      <QueryBoundary query={query}>
        {({ reconciliationReports }) => (
          <DataTable
            caption="End-of-day reports"
            rows={reconciliationReports}
            rowKey={(r) => r.id}
            empty={
              <EmptyState title="No reports yet">
                The first one appears after the clinic closes today.
              </EmptyState>
            }
            columns={[
              {
                id: 'date',
                header: 'Day',
                sortValue: (r) => r.businessDate,
                cell: (r) => <span className="font-semibold">{formatDate(r.businessDate)}</span>,
              },
              {
                id: 'invoiced',
                header: 'Invoiced',
                align: 'right',
                sortValue: (r) => r.invoicedCents,
                cell: (r) => formatMoney(r.invoicedCents),
              },
              {
                id: 'collected',
                header: 'Collected',
                align: 'right',
                sortValue: (r) => r.collectedCents,
                cell: (r) => formatMoney(r.collectedCents),
              },
              {
                id: 'methods',
                header: 'By method',
                cell: (r) => methods(r.byMethod),
                hideOnMobile: true,
              },
              {
                id: 'unbilled',
                header: 'Not billed',
                align: 'right',
                cell: (r) => r.unbilledAppointments,
              },
              {
                id: 'status',
                header: 'Result',
                cell: (r) => {
                  const issues = Array.isArray(r.discrepancies) ? r.discrepancies.length : 0;
                  if (r.status === 'incomplete') return <Badge tone="bad">Incomplete</Badge>;
                  return issues > 0 ? (
                    <Badge tone="warn">{issues} to check</Badge>
                  ) : (
                    <Badge tone="good">Balanced</Badge>
                  );
                },
              },
            ]}
          />
        )}
      </QueryBoundary>
    </>
  );
}
