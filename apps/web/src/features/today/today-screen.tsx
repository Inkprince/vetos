'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  AppointmentsDocument,
  BillingSummaryDocument,
  RemoveWalkInDocument,
  StartWalkInDocument,
  VaccinationsDueDocument,
  VetsDocument,
  WalkInsDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import {
  AppointmentCard,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  PageHeader,
  Select,
  SpeciesIcon,
  StatTile,
  buttonClass,
  useToast,
} from '@vetos/ui';
import { formatDate, formatMoney, minutesBetween } from '@vetos/utils';
import { CalendarPlus, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { QueryBoundary, TextLink, errorMessage } from '@/components/common';
import { WalkInDialog } from './walk-in-dialog';
import { NextStatusButton } from './status-actions';

export function TodayScreen({ today }: { today: string }) {
  const { tenantId, timezone, role, userId } = useSession();
  const can = useCan();
  const [mine, setMine] = useState(role === 'vet');
  const [addWalkIn, setAddWalkIn] = useState(false);
  const appointments = useGqlQuery(
    AppointmentsDocument,
    { clinicId: tenantId ?? '', dateRange: { from: today, to: today }, pagination: { first: 100 } },
    { refetchInterval: 60_000 },
  );
  const billing = useGqlQuery(BillingSummaryDocument, {}, { enabled: can('billing:read') });

  const all = appointments.data?.appointments.edges.map((e) => e.node) ?? [];
  const active = all.filter((a) => a.status !== 'cancelled');
  const list = mine ? active.filter((a) => a.vet?.id === userId) : active;
  const waiting = active.filter((a) => a.status === 'checked_in').length;

  return (
    <>
      <PageHeader
        title="Today"
        description={formatDate(today)}
        actions={
          can('appointments:write') && (
            <>
              <Button
                variant="secondary"
                icon={<UserPlus aria-hidden className="size-5" />}
                onClick={() => setAddWalkIn(true)}
              >
                Add walk-in
              </Button>
              <Link href="/calendar?new=1" className={buttonClass()}>
                <CalendarPlus aria-hidden className="size-5" />
                New appointment
              </Link>
            </>
          )
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Appointments today" value={String(active.length)} />
        <StatTile label="Waiting now" value={String(waiting)} />
        {can('billing:read') && (
          <>
            <StatTile
              label="Collected today"
              value={
                billing.data ? formatMoney(billing.data.billingSummary.collectedTodayCents) : '…'
              }
            />
            <StatTile
              label="Overdue"
              value={billing.data ? formatMoney(billing.data.billingSummary.overdueCents) : '…'}
              {...(billing.data?.billingSummary.overdueCount
                ? {
                    detail: `${billing.data.billingSummary.overdueCount} invoices`,
                    tone: 'bad' as const,
                  }
                : {})}
            />
          </>
        )}
      </div>

      <div className="grid gap-8 xl:grid-cols-[1fr_24rem]">
        <section aria-labelledby="schedule">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="schedule" className="text-xl font-semibold">
              {mine ? 'My schedule' : 'Schedule'}
            </h2>
            {role === 'vet' && (
              <Button variant="secondary" size="sm" onClick={() => setMine((v) => !v)}>
                {mine ? 'Show everyone' : 'Show only mine'}
              </Button>
            )}
          </div>
          <QueryBoundary query={appointments}>
            {() =>
              list.length === 0 ? (
                <Card>
                  <EmptyState title="No appointments today">
                    Walk-ins and new bookings will appear here.
                  </EmptyState>
                </Card>
              ) : (
                <ul className="flex flex-col gap-3">
                  {list.map((a) => (
                    <li key={a.id}>
                      <AppointmentCard
                        startTime={a.startTime}
                        endTime={a.endTime}
                        timezone={timezone}
                        status={a.status}
                        type={a.type}
                        patientName={a.patient?.name ?? 'Unknown patient'}
                        species={a.patient?.species ?? 'other'}
                        ownerName={a.patient?.owner?.fullName ?? null}
                        vetName={mine ? null : (a.vet?.fullName ?? null)}
                        reason={a.reason}
                        allergies={a.patient?.allergies ?? []}
                        action={
                          <div className="flex items-center gap-3">
                            <TextLink
                              href={`/patients/${a.patient?.id ?? ''}${a.status === 'in_progress' ? `/visit?appointment=${a.id}` : ''}`}
                            >
                              {a.status === 'in_progress' && can('records:write')
                                ? 'Write notes'
                                : 'Open record'}
                            </TextLink>
                            <NextStatusButton appointment={a} />
                          </div>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryBoundary>
        </section>
        <div className="flex flex-col gap-8">
          <WalkInQueue />
          <VaccinationsDue />
        </div>
      </div>
      <WalkInDialog open={addWalkIn} onClose={() => setAddWalkIn(false)} />
    </>
  );
}

function WalkInQueue() {
  const can = useCan();
  const toast = useToast();
  const query = useGqlQuery(WalkInsDocument, {}, { refetchInterval: 30_000 });
  const [starting, setStarting] = useState<{ id: string; name: string } | null>(null);
  const remove = useGqlMutation(RemoveWalkInDocument, {
    invalidates: [WalkInsDocument],
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <section aria-labelledby="walk-ins">
      <h2 id="walk-ins" className="mb-3 text-xl font-semibold">
        Walk-in queue
      </h2>
      <Card className="p-0">
        <QueryBoundary query={query}>
          {({ walkIns }) =>
            walkIns.length === 0 ? (
              <p className="p-5 text-ink-2">Nobody is waiting.</p>
            ) : (
              <ol>
                {walkIns.map((w) => (
                  <li
                    key={w.id}
                    className="flex flex-col gap-2 border-b border-line p-4 last:border-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="flex items-center gap-2 font-semibold">
                          <SpeciesIcon
                            species={w.patient?.species ?? 'other'}
                            className="text-ink-2"
                          />
                          {w.patient?.name}
                        </p>
                        <p className="text-ink-2">{w.reason}</p>
                        <p className="text-sm text-ink-2">
                          Waiting {Math.max(0, minutesBetween(new Date(w.arrivedAt), new Date()))}{' '}
                          min
                        </p>
                      </div>
                      {w.priority !== 'routine' && (
                        <Badge tone={w.priority === 'emergency' ? 'bad' : 'warn'}>
                          {w.priority === 'emergency' ? 'Emergency' : 'Urgent'}
                        </Badge>
                      )}
                    </div>
                    {can('appointments:write') && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => setStarting({ id: w.id, name: w.patient?.name ?? '' })}
                        >
                          See now
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={remove.isPending && remove.variables.id === w.id}
                          onClick={() => remove.mutate({ id: w.id })}
                        >
                          Left
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )
          }
        </QueryBoundary>
      </Card>
      {starting && <StartWalkIn {...starting} onClose={() => setStarting(null)} />}
    </section>
  );
}

function StartWalkIn({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const toast = useToast();
  const vets = useGqlQuery(VetsDocument, {});
  const [vetId, setVetId] = useState('');
  const [error, setError] = useState<string>();
  const start = useGqlMutation(StartWalkInDocument, {
    invalidates: [WalkInsDocument, AppointmentsDocument],
    onSuccess: () => {
      toast.success(`${name} is checked in.`);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Who will see ${name}?`}
      footer={
        <Button
          loading={start.isPending}
          onClick={() => (vetId ? start.mutate({ id, vetId }) : setError('Choose a vet.'))}
        >
          Check in
        </Button>
      }
    >
      <Select
        label="Vet"
        placeholder="Choose a vet"
        value={vetId}
        onChange={(e) => setVetId(e.target.value)}
        error={error}
        options={(vets.data?.vets ?? []).map((v) => ({ value: v.id, label: v.fullName }))}
      />
    </Modal>
  );
}

function VaccinationsDue() {
  const { data } = useGqlQuery(VaccinationsDueDocument, { withinDays: 30 });
  const list = data?.vaccinationsDue ?? [];
  if (list.length === 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section aria-labelledby="vaccinations">
      <h2 id="vaccinations" className="mb-3 text-xl font-semibold">
        Vaccinations due
      </h2>
      <Card className="p-0">
        <ul>
          {list.slice(0, 6).map((v) => (
            <li
              key={v.id}
              className="flex items-baseline justify-between gap-3 border-b border-line p-4 last:border-0"
            >
              <span>
                <TextLink href={`/patients/${v.patient?.id ?? ''}?tab=vaccinations`}>
                  {v.patient?.name ?? 'Patient'}
                </TextLink>
                <span className="block text-ink-2">
                  {v.vaccine}, {v.patient?.owner?.fullName}
                </span>
              </span>
              <Badge tone={v.dueOn < today ? 'bad' : 'warn'}>
                {v.dueOn < today ? 'Overdue' : formatDate(v.dueOn)}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
