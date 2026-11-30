'use client';
import { useSession } from '@vetos/auth/react';
import { CancelMyAppointmentDocument, MyAppointmentsDocument } from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  StatusBadge,
  buttonClass,
  useToast,
} from '@vetos/ui';
import { formatDateTime, titleCase } from '@vetos/utils';
import Link from 'next/link';
import { useState } from 'react';
import { QueryBoundary, errorMessage } from '@/components/common';
import { type MyAppointment, splitAppointments } from './shared';

export function AppointmentsScreen() {
  const { timezone } = useSession();
  const toast = useToast();
  const [cancelling, setCancelling] = useState<MyAppointment | null>(null);
  const query = useGqlQuery(MyAppointmentsDocument, {});
  const cancel = useGqlMutation(CancelMyAppointmentDocument, {
    invalidates: [MyAppointmentsDocument],
    onSuccess: () => {
      toast.success('Your appointment is cancelled.');
      setCancelling(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setCancelling(null);
    },
  });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Appointments"
        actions={
          <Link href="/book" className={buttonClass()}>
            Book a visit
          </Link>
        }
      />
      <QueryBoundary query={query}>
        {({ myAppointments }) => {
          const { upcoming, past } = splitAppointments(myAppointments);
          return (
            <>
              <h2 className="mb-3 text-xl font-semibold">Upcoming</h2>
              {upcoming.length === 0 ? (
                <Card className="mb-8">
                  <EmptyState title="Nothing booked" />
                </Card>
              ) : (
                <ul className="mb-8 flex flex-col gap-3">
                  {upcoming.map((a) => (
                    <Card
                      as="li"
                      key={a.id}
                      className="flex flex-wrap items-start justify-between gap-3"
                    >
                      <div>
                        <p className="text-lg font-semibold">
                          {formatDateTime(a.startTime, timezone)}
                        </p>
                        <p>
                          {a.patient?.name}, {titleCase(a.type).toLowerCase()} with{' '}
                          {a.vet?.fullName}
                        </p>
                        {a.reason && <p className="text-ink-2">{a.reason}</p>}
                      </div>
                      <Button
                        variant="danger"
                        size="sm"
                        aria-label={`Cancel ${a.patient?.name ?? ''} on ${formatDateTime(a.startTime, timezone)}`}
                        onClick={() => setCancelling(a)}
                      >
                        Cancel
                      </Button>
                    </Card>
                  ))}
                </ul>
              )}
              <h2 className="mb-3 text-xl font-semibold">Past visits</h2>
              {past.length === 0 ? (
                <Card>
                  <EmptyState title="No past visits" />
                </Card>
              ) : (
                <ul className="flex flex-col gap-3">
                  {past.map((a) => (
                    <Card as="li" key={a.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <p className="font-semibold">
                          {a.patient?.name}, {titleCase(a.type).toLowerCase()}
                        </p>
                        <span className="flex items-center gap-3 text-ink-2">
                          {formatDateTime(a.startTime, timezone)}
                          {a.status !== 'completed' && <StatusBadge status={a.status} />}
                        </span>
                      </div>
                      {a.medicalRecord?.visitSummary && (
                        <p className="mt-2">{a.medicalRecord.visitSummary}</p>
                      )}
                      {a.medicalRecord && a.medicalRecord.treatments.length > 0 && (
                        <ul className="mt-2 list-disc pl-5 text-ink-2">
                          {a.medicalRecord.treatments.map((t) => (
                            <li key={t.id}>
                              {[t.name, t.instructions].filter(Boolean).join('. ')}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  ))}
                </ul>
              )}
            </>
          );
        }}
      </QueryBoundary>
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        title="Cancel this visit?"
        message={
          cancelling
            ? `${cancelling.patient?.name ?? 'Your pet'} on ${formatDateTime(cancelling.startTime, timezone)}.`
            : ''
        }
        confirmLabel="Cancel visit"
        loading={cancel.isPending}
        onConfirm={() => cancelling && cancel.mutate({ id: cancelling.id })}
      />
    </div>
  );
}
