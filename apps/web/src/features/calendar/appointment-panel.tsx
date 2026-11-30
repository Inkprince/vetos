'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  type AppointmentQuery,
  AppointmentDocument,
  AppointmentsDocument,
  CancelAppointmentDocument,
  GenerateInvoiceDocument,
  RescheduleAppointmentDocument,
  UpdateAppointmentStatusDocument,
  VetsDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Alert,
  AllergyNotice,
  Button,
  ConfirmDialog,
  DescriptionList,
  Input,
  InvoiceStatusBadge,
  Select,
  Sheet,
  StatusBadge,
  TextArea,
  buttonClass,
  useToast,
} from '@vetos/ui';
import {
  formatDate,
  formatMoney,
  formatTime,
  localDate,
  localTime,
  titleCase,
  zonedToUtc,
} from '@vetos/utils';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { QueryBoundary, TextLink, errorMessage } from '@/components/common';
import { NextStatusButton } from '@/features/today/status-actions';

type Appointment = AppointmentQuery['appointment'];

export function AppointmentPanel({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const query = useGqlQuery(AppointmentDocument, { id });
  const close = () =>
    router.push(params.size ? `/calendar?${params}` : '/calendar', { scroll: false });
  return (
    <Sheet open onClose={close} title={query.data?.appointment.patient?.name ?? 'Appointment'}>
      <QueryBoundary query={query}>
        {({ appointment }) => <Details appointment={appointment} />}
      </QueryBoundary>
    </Sheet>
  );
}

function Details({ appointment: a }: { appointment: Appointment }) {
  const { timezone } = useSession();
  const can = useCan();
  const toast = useToast();
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const refresh = [AppointmentsDocument, AppointmentDocument];
  const noShow = useGqlMutation(UpdateAppointmentStatusDocument, {
    invalidates: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const invoice = useGqlMutation(GenerateInvoiceDocument, {
    invalidates: refresh,
    onSuccess: ({ generateInvoice: i }) => toast.success(`Invoice ${i.number} created.`),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const upcoming = a.status === 'scheduled' || a.status === 'confirmed';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={a.status} />
        {a.source === 'portal' && <span className="text-ink-2">Booked online</span>}
        {a.seriesId && <span className="text-ink-2">Part of a series</span>}
      </div>
      {a.patient && a.patient.allergies.length > 0 && (
        <AllergyNotice allergies={a.patient.allergies} className="self-start" />
      )}
      <DescriptionList
        items={[
          {
            term: 'When',
            value: `${formatDate(a.startTime, timezone)}, ${formatTime(a.startTime, timezone)} to ${formatTime(a.endTime, timezone)}`,
          },
          { term: 'Type', value: titleCase(a.type) },
          { term: 'Vet', value: a.vet?.fullName ?? 'Not set' },
          { term: 'Owner', value: a.patient?.owner?.fullName ?? 'Not set' },
          ...(a.reason ? [{ term: 'Reason', value: a.reason }] : []),
          ...(a.cancelReason ? [{ term: 'Cancelled', value: a.cancelReason }] : []),
        ]}
      />
      {a.patient && (
        <TextLink href={`/patients/${a.patient.id}`}>Open {a.patient.name}’s record</TextLink>
      )}

      {mode === 'view' && can('appointments:write') && (
        <div className="flex flex-wrap gap-3">
          <NextStatusButton appointment={a} size="md" />
          {a.status === 'in_progress' && can('records:write') && !a.medicalRecord && (
            <Link
              href={`/patients/${a.patient?.id ?? ''}/visit?appointment=${a.id}`}
              className={buttonClass('secondary')}
            >
              Write notes
            </Link>
          )}
          {upcoming && (
            <>
              <Button variant="secondary" onClick={() => setMode('move')}>
                Move
              </Button>
              <Button variant="danger" onClick={() => setMode('cancel')}>
                Cancel appointment
              </Button>
              {Date.parse(a.startTime) < Date.now() && (
                <Button
                  variant="secondary"
                  loading={noShow.isPending}
                  onClick={() => noShow.mutate({ id: a.id, status: 'no_show' })}
                >
                  Did not arrive
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {mode === 'move' && <MoveForm appointment={a} onDone={() => setMode('view')} />}
      <CancelDialog appointment={a} open={mode === 'cancel'} onClose={() => setMode('view')} />

      {a.medicalRecord && (
        <section>
          <h3 className="mb-2 text-lg font-semibold">Visit notes</h3>
          {a.medicalRecord.diagnosis && (
            <p className="font-semibold">{a.medicalRecord.diagnosis}</p>
          )}
          <p className="whitespace-pre-wrap">{a.medicalRecord.notes}</p>
          {a.medicalRecord.treatments.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {a.medicalRecord.treatments.map((t) => (
                <li key={t.id}>{t.name}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      {a.status === 'completed' && (a.invoice || can('billing:write')) && (
        <section>
          <h3 className="mb-2 text-lg font-semibold">Invoice</h3>
          {a.invoice ? (
            <p className="flex flex-wrap items-center gap-3">
              <TextLink href={`/billing/${a.invoice.id}`}>{a.invoice.number}</TextLink>
              <span className="tabular-nums">{formatMoney(a.invoice.totalCents)}</span>
              <InvoiceStatusBadge status={a.invoice.status} />
            </p>
          ) : (
            <Button
              variant="secondary"
              loading={invoice.isPending}
              onClick={() => invoice.mutate({ appointmentId: a.id })}
            >
              Create invoice
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

/** The keyboard and touch route to the same result as dragging on the calendar. */
function MoveForm({ appointment: a, onDone }: { appointment: Appointment; onDone: () => void }) {
  const { timezone } = useSession();
  const toast = useToast();
  const vets = useGqlQuery(VetsDocument, {});
  const [date, setDate] = useState(localDate(new Date(a.startTime), timezone));
  const [time, setTime] = useState(localTime(new Date(a.startTime), timezone));
  const [vetId, setVetId] = useState(a.vet?.id ?? '');
  const [error, setError] = useState<string>();
  const move = useGqlMutation(RescheduleAppointmentDocument, {
    invalidates: [AppointmentsDocument, AppointmentDocument],
    onSuccess: () => {
      toast.success('Appointment moved. The owner has been told.');
      onDone();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = () => {
    if (!date || !time) return setError('Choose a date and time.');
    const start = zonedToUtc(date, time, timezone);
    const end = new Date(start.getTime() + Date.parse(a.endTime) - Date.parse(a.startTime));
    return move.mutate({
      id: a.id,
      newSlot: { startTime: start.toISOString(), endTime: end.toISOString(), vetId },
    });
  };
  return (
    <form
      className="flex flex-col gap-4 rounded-card border border-line p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="text-lg font-semibold">Move appointment</h3>
      {error && <Alert tone="bad">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input
          label="Start time"
          type="time"
          step={300}
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
      </div>
      <Select
        label="Vet"
        value={vetId}
        onChange={(e) => setVetId(e.target.value)}
        options={(vets.data?.vets ?? []).map((v) => ({ value: v.id, label: v.fullName }))}
      />
      <div className="flex gap-3">
        <Button type="submit" loading={move.isPending}>
          Move appointment
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Keep as it is
        </Button>
      </div>
    </form>
  );
}

function CancelDialog({
  appointment: a,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const cancel = useGqlMutation(CancelAppointmentDocument, {
    invalidates: [AppointmentsDocument, AppointmentDocument],
    onSuccess: () => {
      toast.success('Appointment cancelled. The owner has been told.');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title="Cancel this appointment?"
      message={`${a.patient?.owner?.fullName ?? 'The owner'} will be told straight away.`}
      confirmLabel="Cancel appointment"
      loading={cancel.isPending}
      onConfirm={() => cancel.mutate({ id: a.id, ...(reason ? { reason } : {}) })}
    >
      <TextArea
        label="Reason"
        optional
        rows={2}
        className="mt-4"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </ConfirmDialog>
  );
}
