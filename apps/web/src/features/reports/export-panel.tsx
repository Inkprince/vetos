'use client';
import { useSession } from '@vetos/auth/react';
import { ReportExportsDocument, RequestReportDocument } from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Badge, Button, Card, DataTable, Select, buttonClass, useToast } from '@vetos/ui';
import { formatDate, formatDateTime } from '@vetos/utils';
import { useState } from 'react';
import { errorMessage } from '@/components/common';

const KINDS = [
  { value: 'revenue', label: 'Revenue' },
  { value: 'appointments', label: 'Appointments' },
  { value: 'outstanding', label: 'Outstanding invoices' },
  { value: 'staff_utilisation', label: 'Staff utilisation' },
];

export function ExportPanel({
  range,
  tenantIds,
}: {
  range: { from: string; to: string };
  tenantIds?: string[];
}) {
  const { timezone } = useSession();
  const toast = useToast();
  const [kind, setKind] = useState('revenue');
  const [format, setFormat] = useState('csv');
  const query = useGqlQuery(ReportExportsDocument, {}, { refetchInterval: 5_000 });
  const request = useGqlMutation(RequestReportDocument, {
    invalidates: [ReportExportsDocument],
    onSuccess: () => toast.success('Report started. It will appear below when it is ready.'),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rows = query.data?.reportExports ?? [];
  return (
    <Card as="section">
      <h2 className="mb-4 text-lg font-semibold">Export</h2>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <Select
          label="Report"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          options={KINDS}
          className="w-56"
        />
        <Select
          label="Format"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          options={[
            { value: 'csv', label: 'CSV' },
            { value: 'pdf', label: 'PDF' },
          ]}
          className="w-32"
        />
        <Button
          loading={request.isPending}
          onClick={() =>
            request.mutate({
              input: { kind, format, ...range, ...(tenantIds?.length ? { tenantIds } : {}) },
            })
          }
        >
          Export {formatDate(range.from).replace(/ \d{4}$/, '')} to{' '}
          {formatDate(range.to).replace(/ \d{4}$/, '')}
        </Button>
      </div>
      {rows.length > 0 && (
        <DataTable
          caption="Exports"
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            {
              id: 'kind',
              header: 'Report',
              cell: (r) =>
                `${KINDS.find((k) => k.value === r.kind)?.label ?? r.kind}, ${r.format.toUpperCase()}`,
            },
            {
              id: 'created',
              header: 'Requested',
              cell: (r) => formatDateTime(r.createdAt, timezone),
            },
            {
              id: 'status',
              header: 'Result',
              cell: (r) => {
                if (r.downloadUrl)
                  return (
                    <a href={r.downloadUrl} className={buttonClass('secondary', 'sm')}>
                      Download
                    </a>
                  );
                return r.status === 'failed' ? (
                  <Badge tone="bad">{r.error ?? 'Failed'}</Badge>
                ) : (
                  <Badge tone="info">Preparing</Badge>
                );
              },
            },
          ]}
        />
      )}
    </Card>
  );
}
