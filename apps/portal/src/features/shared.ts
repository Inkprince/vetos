import type { MyAppointmentsQuery } from '@vetos/graphql-schema';

export type MyAppointment = MyAppointmentsQuery['myAppointments'][number];

const OPEN = ['scheduled', 'confirmed', 'checked_in', 'in_progress'];

export const isUpcoming = (a: Pick<MyAppointment, 'status' | 'startTime'>, now: Date): boolean =>
  OPEN.includes(a.status) && Date.parse(a.startTime) > now.getTime() - 60 * 60_000;

/** Soonest first for what is coming, most recent first for what has been. */
export function splitAppointments(list: readonly MyAppointment[], now = new Date()) {
  const upcoming = list
    .filter((a) => isUpcoming(a, now))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const past = list
    .filter((a) => !isUpcoming(a, now))
    .sort((a, b) => b.startTime.localeCompare(a.startTime));
  return { upcoming, past };
}
