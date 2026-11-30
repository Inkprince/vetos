'use client';
import { useSession } from '@vetos/auth/react';
import { AuditLogsDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { DataTable, EmptyState, Input, PageHeader, Select } from '@vetos/ui';
import { formatDateTime, titleCase } from '@vetos/utils';
import { useEffect, useState } from 'react';
import { QueryBoundary, useCursorPaging, useDebounced, useUrlState } from '@/components/common';

const TYPES = [
  'patient',
  'medical_history',
  'medical_record',
  'appointment',
  'invoice',
  'owner',
  'staff',
  'attachment',
  'clinic',
  'clinic_settings',
];

export const describeDiff = (diff: unknown): string => {
  if (!diff || typeof diff !== 'object') return '';
  return Object.entries(diff)
    .map(([key, v]) => {
      const name = titleCase(key.replace(/([A-Z])/g, '_$1').toLowerCase());
      if (v && typeof v === 'object' && 'to' in v)
        return `${name}: ${JSON.stringify((v as { from?: unknown }).from ?? null)} to ${JSON.stringify((v as { to: unknown }).to)}`;
      return `${name}: ${typeof v === 'string' ? v : JSON.stringify(v)}`;
    })
    .join(', ');
};

export function AuditScreen() {
  const { timezone } = useSession();
  const url = useUrlState();
  const { set } = url;
  const [text, setText] = useState(url.get('q') ?? '');
  const search = useDebounced(text.trim());
  const current = url.get('q') ?? '';
  useEffect(() => {
    if (search !== current) set({ q: search, after: null, before: null });
  }, [search, current, set]);
  const paging = useCursorPaging(50);
  const entityType = url.get('type');
  const query = useGqlQuery(
    AuditLogsDocument,
    { search: search || null, entityType, pagination: paging.pagination },
    { keepPrevious: true },
  );
  return (
    <>
      <PageHeader
        title="Audit trail"
        description="Who viewed or changed what. Entries cannot be edited or deleted."
      />
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <Input
          label="Person"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-64"
        />
        <Select
          label="Record type"
          placeholder="All types"
          value={entityType ?? ''}
          onChange={(e) => set({ type: e.target.value, after: null, before: null })}
          options={TYPES.map((t) => ({ value: t, label: titleCase(t) }))}
          className="w-56"
        />
      </div>
      <QueryBoundary query={query}>
        {({ auditLogs }) => (
          <DataTable
            caption="Audit entries"
            rows={auditLogs.edges.map((e) => e.node)}
            rowKey={(l) => l.id}
            pagination={paging.controls(auditLogs.pageInfo, auditLogs.totalCount)}
            empty={<EmptyState title="No entries match" />}
            columns={[
              { id: 'when', header: 'When', cell: (l) => formatDateTime(l.createdAt, timezone) },
              {
                id: 'who',
                header: 'Who',
                cell: (l) => <span className="font-semibold">{l.actorName}</span>,
              },
              { id: 'what', header: 'Action', cell: (l) => titleCase(l.action) },
              { id: 'record', header: 'Record', cell: (l) => titleCase(l.entityType) },
              {
                id: 'detail',
                header: 'Detail',
                cell: (l) => <span className="break-words text-ink-2">{describeDiff(l.diff)}</span>,
                hideOnMobile: true,
              },
            ]}
          />
        )}
      </QueryBoundary>
    </>
  );
}
