'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  type AppointmentFieldsFragment,
  AppointmentsDocument,
  WalkInsDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';

export const dayQuery = (clinicId: string | null, day: string) => ({
  clinicId: clinicId ?? '',
  dateRange: { from: day, to: day },
  pagination: { first: 100 },
});

/** Today's visits and the walk-in queue, read once and shared by the sidebar, the top bar and the desk. */
export function useClinicDay(today: string) {
  const { tenantId } = useSession();
  const enabled = tenantId !== null && useCan()('appointments:read');
  const appointments = useGqlQuery(AppointmentsDocument, dayQuery(tenantId, today), {
    enabled,
    refetchInterval: 60_000,
  });
  const walkIns = useGqlQuery(WalkInsDocument, {}, { enabled, refetchInterval: 30_000 });
  const visits = (appointments.data?.appointments.edges ?? [])
    .map((e) => e.node)
    .filter((a) => a.status !== 'cancelled');
  const queue = walkIns.data?.walkIns ?? [];
  const arrived = visits.filter((a) => a.status === 'checked_in');
  return {
    appointments,
    walkIns,
    visits,
    queue,
    arrived,
    /** Everyone in the waiting room: walk-ins nobody has taken, and booked visits checked in. */
    waiting: queue.length + arrived.length,
    emergencies: queue.filter((w) => w.priority === 'emergency').length,
  };
}

export type Visit = AppointmentFieldsFragment;

const upcoming = (a: Visit) => a.status === 'scheduled' || a.status === 'confirmed';

/** The next booked visit, for one vet or the whole clinic. Late arrivals still count as next. */
export function nextVisit(visits: readonly Visit[], vetId?: string | null): Visit | null {
  return (
    visits
      .filter((a) => upcoming(a) && (!vetId || a.vet?.id === vetId))
      .sort((a, b) => a.startTime.localeCompare(b.startTime))[0] ?? null
  );
}

export const STAGES = [
  { id: 'due', label: 'Still to come', statuses: ['scheduled', 'confirmed'] },
  { id: 'arrived', label: 'Waiting', statuses: ['checked_in'] },
  { id: 'with-vet', label: 'With the vet', statuses: ['in_progress'] },
  { id: 'done', label: 'Finished', statuses: ['completed'] },
  { id: 'missed', label: 'Did not come', statuses: ['no_show'] },
] as const;
export type Stage = (typeof STAGES)[number];

export const inStage = (stage: Stage, a: Visit): boolean =>
  (stage.statuses as readonly string[]).includes(a.status);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The one thing to know on opening the app, most pressing first. */
export function headline(
  day: { emergencies: number; waiting: number; visits: readonly Visit[] },
  next: Visit | null,
  timeOf: (iso: string) => string,
): string {
  if (day.emergencies > 0)
    return `${count(day.emergencies, 'emergency is', 'emergencies are')} waiting`;
  if (day.waiting > 0) return `${count(day.waiting, 'animal is', 'animals are')} waiting`;
  if (next) return `${next.patient?.name ?? 'The next visit'} is next at ${timeOf(next.startTime)}`;
  if (day.visits.some((a) => a.status === 'in_progress')) return 'The last visit is under way';
  return day.visits.length > 0 ? 'Every visit is finished' : 'Nothing is booked today';
}

export const greeting = (hour: number): string =>
  hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

/** "Dr James Whitlock" is greeted as James. */
export const firstName = (name: string): string => {
  const [first = '', second] = name.trim().split(/\s+/);
  return /^(dr|mr|mrs|ms|prof)\.?$/i.test(first) && second ? second : first;
};
