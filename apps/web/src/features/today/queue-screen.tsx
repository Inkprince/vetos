'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  AppointmentsDocument,
  RemoveWalkInDocument,
  StartWalkInDocument,
  VetsDocument,
  WalkInsDocument,
  type WalkInsQuery,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import { Button, Card, EmptyState, PageHeader, Select, SpeciesIcon, useToast } from '@vetos/ui';
import { formatTime } from '@vetos/utils';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { QueryBoundary, TextLink, errorMessage } from '@/components/common';
import { WaitingBench } from './illustrations';
import { NextStatusButton } from './status-actions';
import { type Visit, useClinicDay } from './waiting-room';
import { WalkInDialog } from './walk-in-dialog';
import { PriorityBadge, minutesWaiting } from './walk-ins';

type WalkIn = WalkInsQuery['walkIns'][number];

/** Everyone in the waiting room, each with a one-step way to move on. */
export function QueueScreen({ today }: { today: string }) {
  const can = useCan();
  const day = useClinicDay(today);
  const [addWalkIn, setAddWalkIn] = useState(false);
  return (
    <>
      <PageHeader
        title="Waiting room"
        description="Emergencies first, then the order people arrived."
        actions={
          can('appointments:write') && (
            <Button
              icon={<UserPlus aria-hidden className="size-5" />}
              onClick={() => setAddWalkIn(true)}
            >
              Add walk-in
            </Button>
          )
        }
      />
      <QueryBoundary query={day.walkIns}>
        {({ walkIns }) => (
          <QueryBoundary query={day.appointments}>
            {() =>
              day.waiting === 0 ? (
                <Card className="overflow-hidden pb-0">
                  <EmptyState
                    className="pb-6"
                    title="Nobody is waiting"
                    action={<TextLink href="/">Go to Today</TextLink>}
                  >
                    Walk-ins and booked visits appear here when they arrive.
                  </EmptyState>
                  <div className="mx-auto w-56">
                    <WaitingBench />
                  </div>
                </Card>
              ) : (
                <div className="flex flex-col gap-10">
                  <Group title="Walk-ins" count={walkIns.length} empty="No walk-ins are waiting.">
                    {walkIns.map((w) => (
                      <WalkInRow key={w.id} walkIn={w} />
                    ))}
                  </Group>
                  <Group
                    title="Checked in for a booked visit"
                    count={day.arrived.length}
                    empty="Nobody with a booking is waiting."
                  >
                    {day.arrived.map((a) => (
                      <ArrivedRow key={a.id} visit={a} />
                    ))}
                  </Group>
                </div>
              )
            }
          </QueryBoundary>
        )}
      </QueryBoundary>
      <WalkInDialog open={addWalkIn} onClose={() => setAddWalkIn(false)} />
    </>
  );
}

function Group({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 heading text-xl">
        {title} <span className="font-normal text-ink-2">({count})</span>
      </h2>
      <Card className="p-0">
        {count === 0 ? <p className="p-5 text-ink-2">{empty}</p> : <ol>{children}</ol>}
      </Card>
    </section>
  );
}

const ROW =
  'grid items-center gap-x-6 gap-y-4 border-b border-line p-5 last:border-0 lg:grid-cols-[1fr_9rem_24rem]';

function WalkInRow({ walkIn: w }: { walkIn: WalkIn }) {
  const can = useCan();
  const toast = useToast();
  const name = w.patient?.name ?? 'Unknown patient';
  const vets = useGqlQuery(VetsDocument, {});
  const [vetId, setVetId] = useState('');
  const [error, setError] = useState<string>();
  const start = useGqlMutation(StartWalkInDocument, {
    invalidates: [WalkInsDocument, AppointmentsDocument],
    onSuccess: () => toast.success(`${name} is checked in.`),
    onError: (e) => setError(errorMessage(e)),
  });
  const remove = useGqlMutation(RemoveWalkInDocument, {
    invalidates: [WalkInsDocument],
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <li className={ROW}>
      <div>
        <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          <SpeciesIcon species={w.patient?.species ?? 'other'} className="text-ink-2" />
          {w.patient ? (
            <Link href={`/patients/${w.patient.id}`} className="underline-offset-4 hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
          <PriorityBadge priority={w.priority} />
        </p>
        <p>{w.reason}</p>
        <p className="text-sm text-ink-2">{w.patient?.owner?.fullName}</p>
      </div>
      <p className="text-ink-2 tabular-nums">Waiting {minutesWaiting(w.arrivedAt)} min</p>
      {can('appointments:write') && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            className="min-w-40 flex-1"
            label={`Vet for ${name}`}
            placeholder="Choose a vet"
            value={vetId}
            error={error}
            onChange={(e) => {
              setVetId(e.target.value);
              setError(undefined);
            }}
            options={(vets.data?.vets ?? []).map((v) => ({ value: v.id, label: v.fullName }))}
          />
          <Button
            loading={start.isPending}
            onClick={() =>
              vetId ? start.mutate({ id: w.id, vetId }) : setError('Choose a vet first.')
            }
          >
            Check in
          </Button>
          <Button
            variant="ghost"
            aria-label={`${name} left`}
            loading={remove.isPending}
            onClick={() => remove.mutate({ id: w.id })}
          >
            Left
          </Button>
        </div>
      )}
    </li>
  );
}

function ArrivedRow({ visit: a }: { visit: Visit }) {
  const { timezone } = useSession();
  return (
    <li className={ROW}>
      <div>
        <p className="flex items-center gap-2 text-lg font-semibold">
          <SpeciesIcon species={a.patient?.species ?? 'other'} className="text-ink-2" />
          <Link
            href={`/patients/${a.patient?.id ?? ''}`}
            className="underline-offset-4 hover:underline"
          >
            {a.patient?.name ?? 'Unknown patient'}
          </Link>
        </p>
        {a.reason && <p>{a.reason}</p>}
        <p className="text-sm text-ink-2">{a.patient?.owner?.fullName}</p>
      </div>
      <p className="text-ink-2 tabular-nums">Booked {formatTime(a.startTime, timezone)}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>{a.vet?.fullName}</p>
        <NextStatusButton appointment={a} size="md" />
      </div>
    </li>
  );
}
