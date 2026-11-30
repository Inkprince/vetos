'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  AppointmentsDocument,
  RescheduleAppointmentDocument,
  VetsDocument,
} from '@vetos/graphql-schema';
import { patchQueries, useGqlMutation, useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Calendar,
  type CalendarEvent,
  type CalendarView,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import {
  addDays,
  addMonths,
  formatDate,
  localDate,
  monthGrid,
  startOfWeek,
  titleCase,
} from '@vetos/utils';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { QueryBoundary, errorMessage, useUrlState } from '@/components/common';
import { BookingDialog } from './booking-dialog';

const VIEWS: CalendarView[] = ['day', 'week', 'month'];

export function rangeFor(view: CalendarView, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: date };
  if (view === 'week') return { from: startOfWeek(date), to: addDays(startOfWeek(date), 6) };
  const grid = monthGrid(date);
  return { from: grid[0] ?? date, to: grid.at(-1) ?? date };
}

export const step = (view: CalendarView, date: string, direction: 1 | -1): string => {
  if (view === 'month') return addMonths(date, direction);
  return addDays(date, direction * (view === 'week' ? 7 : 1));
};

const heading = (view: CalendarView, date: string): string => {
  if (view === 'day') return formatDate(date);
  if (view === 'month')
    return new Intl.DateTimeFormat('en-AU', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));
  const { from, to } = rangeFor('week', date);
  return `${formatDate(from).replace(/ \d{4}$/, '')} to ${formatDate(to)}`;
};

export function CalendarScreen() {
  const { tenantId, timezone } = useSession();
  const can = useCan();
  const toast = useToast();
  const router = useRouter();
  const url = useUrlState();
  const today = localDate(new Date(), timezone);
  const view = VIEWS.find((v) => v === url.get('view')) ?? 'week';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(url.get('date') ?? '')
    ? (url.get('date') ?? today)
    : today;
  const vetId = url.get('vet');
  const newSlot = url.get('new');

  const appointments = useGqlQuery(
    AppointmentsDocument,
    {
      clinicId: tenantId ?? '',
      dateRange: rangeFor(view, date),
      ...(vetId ? { vetId } : {}),
      pagination: { first: 100 },
    },
    { keepPrevious: true, refetchInterval: 60_000 },
  );
  const vetsQuery = useGqlQuery(VetsDocument, {});
  const vets = useMemo(
    () => (vetsQuery.data?.vets ?? []).map((v) => ({ id: v.id, name: v.fullName })),
    [vetsQuery.data],
  );

  const move = useGqlMutation(RescheduleAppointmentDocument, {
    invalidates: [AppointmentsDocument],
    optimistic: (client, { id, newSlot: slot }) =>
      patchQueries(client, AppointmentsDocument, (d) => ({
        appointments: {
          ...d.appointments,
          edges: d.appointments.edges.map((e) =>
            e.node.id === id
              ? {
                  ...e,
                  node: {
                    ...e.node,
                    startTime: slot.startTime,
                    endTime: slot.endTime,
                    vet: e.node.vet && slot.vetId ? { ...e.node.vet, id: slot.vetId } : e.node.vet,
                  },
                }
              : e,
          ),
        },
      })),
    onSuccess: () => toast.success('Appointment moved. The owner has been told.'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const connection = appointments.data?.appointments;
  const events: CalendarEvent[] = useMemo(
    () =>
      (connection?.edges ?? []).map(({ node: a }) => ({
        id: a.id,
        startTime: a.startTime,
        endTime: a.endTime,
        title: a.patient?.name ?? 'Patient',
        subtitle: [titleCase(a.type), a.patient?.owner?.fullName].filter(Boolean).join(', '),
        status: a.status,
        vetId: a.vet?.id ?? '',
      })),
    [connection],
  );
  const query = new URLSearchParams({ view, date, ...(vetId ? { vet: vetId } : {}) });

  return (
    <>
      <PageHeader
        title="Calendar"
        actions={
          can('appointments:write') && (
            <Button
              icon={<CalendarPlus aria-hidden className="size-5" />}
              onClick={() => url.set({ new: '1' })}
            >
              New appointment
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => url.set({ date: today })}>
            Today
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Previous ${view}`}
            onClick={() => url.set({ date: step(view, date, -1) })}
            icon={<ChevronLeft aria-hidden className="size-4" />}
          />
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Next ${view}`}
            onClick={() => url.set({ date: step(view, date, 1) })}
            icon={<ChevronRight aria-hidden className="size-4" />}
          />
          <h2 className="ml-2 text-lg font-semibold" aria-live="polite">
            {heading(view, date)}
          </h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Vet"
            value={vetId ?? ''}
            onChange={(e) => url.set({ vet: e.target.value })}
            placeholder="All vets"
            options={vets.map((v) => ({ value: v.id, label: v.name }))}
            className="w-52"
          />
          <div
            role="group"
            aria-label="View"
            className="flex rounded-control border border-line-strong"
          >
            {VIEWS.map((v) => (
              <Button
                key={v}
                variant={v === view ? 'primary' : 'ghost'}
                aria-pressed={v === view}
                className="min-h-10.5 rounded-none first:rounded-l-control last:rounded-r-control"
                onClick={() => url.set({ view: v })}
              >
                {titleCase(v)}
              </Button>
            ))}
          </div>
        </div>
      </div>
      {connection?.pageInfo.hasNextPage && (
        <Alert tone="warn" className="mb-4">
          Showing the first 100 of {connection.totalCount} appointments. Choose a vet or a shorter
          view to see the rest.
        </Alert>
      )}
      <QueryBoundary query={appointments}>
        {() => (
          <Calendar
            view={view}
            date={date}
            timezone={timezone}
            events={events}
            vets={vetId ? vets.filter((v) => v.id === vetId) : vets}
            onSelect={(id) =>
              router.push(`/calendar/appointment/${id}?${query}`, { scroll: false })
            }
            onOpenDay={(d) => url.set({ view: 'day', date: d })}
            {...(can('appointments:write')
              ? {
                  onCreate: (s) => url.set({ new: s.startTime, newVet: s.vetId }),
                  onMove: (m) =>
                    move.mutate({
                      id: m.id,
                      newSlot: { startTime: m.startTime, endTime: m.endTime, vetId: m.vetId },
                    }),
                }
              : {})}
          />
        )}
      </QueryBoundary>
      {newSlot && can('appointments:write') && (
        <BookingDialog
          vets={vets}
          date={date}
          startTime={newSlot === '1' ? null : newSlot}
          vetId={url.get('newVet') ?? vetId}
          patient={
            url.get('patient')
              ? { id: url.get('patient') ?? '', name: url.get('patientName') ?? 'Selected patient' }
              : null
          }
          onClose={() => url.set({ new: null, newVet: null, patient: null, patientName: null })}
        />
      )}
    </>
  );
}
