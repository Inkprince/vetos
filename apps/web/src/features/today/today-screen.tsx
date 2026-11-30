'use client';
import { useCan, useSession } from '@vetos/auth/react';
import { BillingSummaryDocument, VaccinationsDueDocument } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import { AppointmentCard, Badge, Button, Card, EmptyState, buttonClass, cn } from '@vetos/ui';
import { formatDate, formatMoney, formatTime, localParts } from '@vetos/utils';
import { CalendarPlus, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { QueryBoundary, TextLink, useUrlState } from '@/components/common';
import { Letters, Receipts, Vaccines, WaitingBench } from './illustrations';
import { StageTrack } from './stage-track';
import { NextStatusButton } from './status-actions';
import {
  STAGES,
  type Visit,
  firstName,
  greeting,
  headline,
  inStage,
  nextVisit,
  useClinicDay,
} from './waiting-room';
import { WalkInDialog } from './walk-in-dialog';
import { WalkInQueue } from './walk-ins';

const GROUPS = [
  { title: 'In the clinic now', stages: ['arrived', 'with-vet'] },
  { title: 'Still to come', stages: ['due'] },
  { title: 'Finished', stages: ['done', 'missed'] },
];

/** The desk: what needs somebody now, where every visit stands, then the day in order. */
export function TodayScreen({ today }: { today: string }) {
  const { name, timezone, role, userId } = useSession();
  const can = useCan();
  const url = useUrlState();
  const [mine, setMine] = useState(role === 'vet');
  const [addWalkIn, setAddWalkIn] = useState(false);
  const day = useClinicDay(today);
  const { appointments } = day;

  const visits = mine ? day.visits.filter((a) => a.vet?.id === userId) : day.visits;
  const next = nextVisit(day.visits, role === 'vet' ? userId : null);
  const stage = STAGES.find((s) => s.id === url.get('stage'));
  // Moving a visit on sends its card to another group; keyboard focus follows it there.
  const moved = useRef<string | null>(null);
  const standing = day.visits.map((a) => `${a.id}:${a.status}`).join();
  useEffect(() => {
    if (!moved.current || document.activeElement !== document.body) return;
    document.getElementById(`visit-${moved.current}`)?.focus();
    moved.current = null;
  }, [standing]);
  const onMove = (id: string) => {
    moved.current = id;
  };
  const ready = appointments.data !== undefined && day.walkIns.data !== undefined;

  return (
    <>
      <section
        aria-labelledby="page-title"
        className="mb-8 flex flex-wrap gap-6 overflow-hidden rounded-card bg-surface-2 p-5 sm:p-8 xl:flex-nowrap"
      >
        <div className="flex min-w-0 flex-1 basis-80 flex-col justify-between gap-7">
          <div>
            <h1 id="page-title" className="heading text-lg">
              Today
              <span className="font-normal text-ink-2">, {formatDate(today)}</span>
            </h1>
            <p className="mt-5 text-ink-2" suppressHydrationWarning>
              {greeting(localParts(new Date(), timezone).hour)}, {firstName(name)}
            </p>
            <p className="display mt-1 max-w-lg text-4xl text-balance sm:text-5xl">
              {ready ? headline(day, next, (iso) => formatTime(iso, timezone)) : 'Loading the day'}
            </p>
          </div>
          {can('appointments:write') && (
            <div className="flex flex-wrap gap-3">
              <Link href="/calendar?new=1" className={buttonClass()}>
                <CalendarPlus aria-hidden className="size-5" />
                New appointment
              </Link>
              <Button
                variant="secondary"
                icon={<UserPlus aria-hidden className="size-5" />}
                onClick={() => setAddWalkIn(true)}
              >
                Add walk-in
              </Button>
            </div>
          )}
        </div>
        <Tiles waiting={day.waiting} emergencies={day.emergencies} />
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="stages" className="heading text-xl">
          {mine ? 'Where my visits stand' : 'Where every visit stands'}
        </h2>
        {role === 'vet' && (
          <Button variant="secondary" size="sm" onClick={() => setMine((v) => !v)}>
            {mine ? 'Show everyone' : 'Show only mine'}
          </Button>
        )}
      </div>
      <StageTrack
        labelledBy="stages"
        visits={visits}
        selected={stage?.id ?? null}
        onSelect={(id) => url.set({ stage: id })}
      />

      <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_24rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <QueryBoundary query={appointments}>
            {() =>
              stage ? (
                <VisitList
                  title={stage.label}
                  visits={visits.filter((a) => inStage(stage, a))}
                  showVet={!mine}
                  onMove={onMove}
                  action={
                    <Button variant="ghost" size="sm" onClick={() => url.set({ stage: null })}>
                      Show every visit
                    </Button>
                  }
                />
              ) : visits.length === 0 ? (
                <Card>
                  <EmptyState title="No appointments today">
                    Walk-ins and new bookings will appear here.
                  </EmptyState>
                </Card>
              ) : (
                GROUPS.map((g) => {
                  const list = visits.filter((a) =>
                    STAGES.some((s) => g.stages.includes(s.id) && inStage(s, a)),
                  );
                  return list.length === 0 ? null : (
                    <VisitList
                      key={g.title}
                      title={g.title}
                      visits={list}
                      showVet={!mine}
                      onMove={onMove}
                    />
                  );
                })
              )
            }
          </QueryBoundary>
        </div>
        <div className="flex flex-col gap-8">
          <WalkInQueue />
          <VaccinationsDue />
        </div>
      </div>
      <WalkInDialog open={addWalkIn} onClose={() => setAddWalkIn(false)} />
    </>
  );
}

function Tile({
  href,
  title,
  detail,
  tone,
  alert,
  children,
}: {
  href: string;
  title: string;
  detail: string;
  tone: 'paper' | 'lime' | 'forest';
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex min-h-24 min-w-44 flex-1 flex-col justify-between overflow-hidden rounded-card p-5 transition duration-300 ease-out-soft hover:-translate-y-1 sm:min-h-64 xl:w-48 xl:flex-none',
        // Art direction, not theme: the drawings are inked for these three grounds.
        tone === 'paper' && 'bg-[#fffdf8] text-[#0c1c15]',
        tone === 'lime' && 'bg-[#a8e86b] text-[#0c1c15]',
        tone === 'forest' && 'bg-[#0f3d2e] text-[#f0ebe6]',
      )}
    >
      <span>
        <span className="heading block text-2xl">{title}</span>
        <span className={cn('mt-1.5 block text-sm', alert && 'font-bold')}>{detail}</span>
      </span>
      <span className="-mx-1 mt-4 -mb-5 block transition duration-500 ease-spring group-hover:-translate-y-1 max-sm:hidden">
        {children}
      </span>
    </Link>
  );
}

function Tiles({ waiting, emergencies }: { waiting: number; emergencies: number }) {
  const can = useCan();
  const billing = useGqlQuery(BillingSummaryDocument, {}, { enabled: can('billing:read') });
  const { data } = useGqlQuery(VaccinationsDueDocument, { withinDays: 30 });
  const due = data?.vaccinationsDue.length;
  const money = billing.data?.billingSummary;
  return (
    <div className="flex min-w-0 flex-[2] basis-full flex-wrap gap-4 sm:basis-[36rem] xl:flex-none xl:basis-auto">
      <Tile
        href="/queue"
        tone="lime"
        title="Waiting room"
        alert={emergencies > 0}
        detail={
          emergencies > 0
            ? `${waiting} waiting, ${emergencies} ${emergencies === 1 ? 'emergency' : 'emergencies'}`
            : waiting === 0
              ? 'Nobody waiting'
              : `${waiting} waiting`
        }
      >
        <WaitingBench />
      </Tile>
      <Tile
        href="#vaccinations"
        tone="paper"
        title="Vaccinations"
        detail={due === undefined ? 'Checking' : due === 0 ? 'None due this month' : `${due} due`}
      >
        <Vaccines />
      </Tile>
      {can('billing:read') ? (
        <Tile
          href="/billing"
          tone="forest"
          title="Billing"
          detail={
            money
              ? `${formatMoney(money.collectedTodayCents)} collected today, ${formatMoney(money.overdueCents)} overdue`
              : 'Checking'
          }
        >
          <Receipts />
        </Tile>
      ) : (
        can('messages:read') && (
          <Tile href="/messages" tone="forest" title="Messages" detail="From pet owners">
            <Letters />
          </Tile>
        )
      )}
    </div>
  );
}

function VisitList({
  title,
  visits,
  showVet,
  onMove,
  action,
}: {
  title: string;
  visits: readonly Visit[];
  showVet: boolean;
  onMove: (id: string) => void;
  action?: ReactNode;
}) {
  const { timezone } = useSession();
  const can = useCan();
  return (
    <section aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="heading text-xl">{title}</h2>
        {action}
      </div>
      {visits.length === 0 ? (
        <Card>
          <EmptyState title="No visits here right now" />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {visits.map((a) => (
            <li key={a.id} id={`visit-${a.id}`} tabIndex={-1} className="rounded-card">
              <AppointmentCard
                startTime={a.startTime}
                endTime={a.endTime}
                timezone={timezone}
                status={a.status}
                type={a.type}
                patientName={a.patient?.name ?? 'Unknown patient'}
                species={a.patient?.species ?? 'other'}
                ownerName={a.patient?.owner?.fullName ?? null}
                vetName={showVet ? (a.vet?.fullName ?? null) : null}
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
                    <NextStatusButton appointment={a} onMove={() => onMove(a.id)} />
                  </div>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function VaccinationsDue() {
  const { data } = useGqlQuery(VaccinationsDueDocument, { withinDays: 30 });
  const list = data?.vaccinationsDue ?? [];
  if (list.length === 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section aria-labelledby="vaccinations" className="scroll-mt-24">
      <h2 id="vaccinations" className="mb-3 scroll-mt-24 heading text-xl">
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
