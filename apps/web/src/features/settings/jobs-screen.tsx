'use client';
import { useSession } from '@vetos/auth/react';
import {
  DismissDeadLetterDocument,
  JobMonitorDocument,
  RetryDeadLetterDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Badge, Button, DataTable, EmptyState, PageHeader, StatTile, useToast } from '@vetos/ui';
import { formatDateTime, titleCase } from '@vetos/utils';
import { QueryBoundary, errorMessage } from '@/components/common';

const JOB_NAMES: Record<string, string> = {
  'notification.deliver': 'Send a notification',
  'invoice.generate': 'Create an invoice',
  'reconciliation.run': 'End-of-day report',
  'attachment.process': 'Check an uploaded file',
  'crm.syncOwner': 'Sync an owner to the CRM',
  'report.generate': 'Build a report',
};

export function JobsScreen() {
  const { timezone } = useSession();
  const toast = useToast();
  const query = useGqlQuery(JobMonitorDocument, {}, { refetchInterval: 10_000 });
  const onError = (e: Error) => toast.error(errorMessage(e));
  const retry = useGqlMutation(RetryDeadLetterDocument, {
    invalidates: [JobMonitorDocument],
    onSuccess: () => toast.success('Queued to run again.'),
    onError,
  });
  const dismiss = useGqlMutation(DismissDeadLetterDocument, {
    invalidates: [JobMonitorDocument],
    onSuccess: () => toast.success('Dismissed.'),
    onError,
  });
  return (
    <>
      <PageHeader title="Background jobs" />
      <QueryBoundary query={query}>
        {({ queueStatistics, deadLetters }) => {
          const sum = (k: 'waiting' | 'active' | 'delayed') =>
            queueStatistics.reduce((n, q) => n + q[k], 0);
          const open = deadLetters.filter((d) => !d.resolvedAt).length;
          return (
            <>
              <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile label="Waiting" value={String(sum('waiting'))} />
                <StatTile label="Running" value={String(sum('active'))} />
                <StatTile label="Scheduled" value={String(sum('delayed'))} />
                <StatTile
                  label="Failed and unresolved"
                  value={String(open)}
                  {...(open > 0 ? { detail: 'Needs attention', tone: 'bad' as const } : {})}
                />
              </div>
              <h2 className="mb-3 text-xl font-semibold">Failed jobs</h2>
              <DataTable
                caption="Failed jobs"
                rows={deadLetters}
                rowKey={(d) => d.id}
                empty={<EmptyState title="Nothing has failed" />}
                columns={[
                  {
                    id: 'job',
                    header: 'Job',
                    cell: (d) => (
                      <span className="font-semibold">
                        {JOB_NAMES[d.jobName] ?? titleCase(d.jobName)}
                      </span>
                    ),
                  },
                  {
                    id: 'error',
                    header: 'Last error',
                    cell: (d) => <span className="break-words">{d.error}</span>,
                  },
                  { id: 'attempts', header: 'Attempts', align: 'right', cell: (d) => d.attempts },
                  {
                    id: 'when',
                    header: 'Failed',
                    cell: (d) => formatDateTime(d.createdAt, timezone),
                  },
                  {
                    id: 'action',
                    header: 'Action',
                    cell: (d) =>
                      d.resolvedAt ? (
                        <Badge tone="good">Resolved</Badge>
                      ) : (
                        <span className="flex gap-2">
                          <Button
                            size="sm"
                            loading={retry.isPending && retry.variables.id === d.id}
                            onClick={() => retry.mutate({ id: d.id })}
                          >
                            Run again
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => dismiss.mutate({ id: d.id })}
                          >
                            Dismiss
                          </Button>
                        </span>
                      ),
                  },
                ]}
              />
            </>
          );
        }}
      </QueryBoundary>
    </>
  );
}
