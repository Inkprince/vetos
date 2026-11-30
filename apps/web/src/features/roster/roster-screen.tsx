'use client';
import { useCan, useSession } from '@vetos/auth/react';
import {
  AddUnavailabilityDocument,
  CreateShiftDocument,
  DeleteShiftDocument,
  RemoveUnavailabilityDocument,
  RosterDocument,
  StaffDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '@vetos/ui';
import {
  addDays,
  eachDate,
  formatDate,
  formatTime,
  localDate,
  startOfWeek,
  titleCase,
} from '@vetos/utils';
import { shiftSchema, unavailabilitySchema } from '@vetos/validators';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useState } from 'react';
import { QueryBoundary, errorMessage, useUrlState } from '@/components/common';

const dayName = (d: string) =>
  new Intl.DateTimeFormat('en-AU', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${d}T00:00:00Z`),
  );

export function RosterScreen() {
  const { timezone, userId } = useSession();
  const can = useCan();
  const toast = useToast();
  const url = useUrlState();
  const today = localDate(new Date(), timezone);
  const week = startOfWeek(url.get('week') ?? today);
  const range = { from: week, to: addDays(week, 6) };
  const query = useGqlQuery(RosterDocument, { dateRange: range }, { keepPrevious: true });
  const [dialog, setDialog] = useState<{ kind: 'shift'; date: string } | { kind: 'leave' } | null>(
    null,
  );
  const manage = can('roster:manage');
  const removeShift = useGqlMutation(DeleteShiftDocument, {
    invalidates: [RosterDocument],
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removeLeave = useGqlMutation(RemoveUnavailabilityDocument, {
    invalidates: [RosterDocument],
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="Roster"
        actions={
          <>
            <Button variant="secondary" onClick={() => setDialog({ kind: 'leave' })}>
              Add leave
            </Button>
            {manage && (
              <Button
                onClick={() =>
                  setDialog({
                    kind: 'shift',
                    date: today >= range.from && today <= range.to ? today : range.from,
                  })
                }
              >
                Add shift
              </Button>
            )}
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => url.set({ week: null })}>
          This week
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label="Previous week"
          icon={<ChevronLeft aria-hidden className="size-4" />}
          onClick={() => url.set({ week: addDays(week, -7) })}
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label="Next week"
          icon={<ChevronRight aria-hidden className="size-4" />}
          onClick={() => url.set({ week: addDays(week, 7) })}
        />
        <h2 className="ml-2 text-lg font-semibold">
          {formatDate(range.from).replace(/ \d{4}$/, '')} to {formatDate(range.to)}
        </h2>
      </div>
      <QueryBoundary query={query}>
        {({ shifts, unavailability }) => (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {eachDate(range.from, range.to).map((date) => {
              const day = shifts.filter((s) => localDate(new Date(s.startTime), timezone) === date);
              const leave = unavailability.filter((u) => u.fromDate <= date && u.toDate >= date);
              return (
                <Card as="section" key={date} className="p-4">
                  <h3 className="mb-3 flex items-baseline justify-between gap-2 font-semibold">
                    <span>
                      {dayName(date)}{' '}
                      <span className="font-normal text-ink-2">
                        {formatDate(date).replace(/ \d{4}$/, '')}
                      </span>
                    </span>
                    {date === today && <Badge tone="brand">Today</Badge>}
                  </h3>
                  {day.length === 0 && leave.length === 0 && (
                    <p className="text-ink-2">Nobody rostered</p>
                  )}
                  <ul className="flex flex-col gap-2">
                    {day.map((s) => (
                      <li key={s.id} className="flex items-start justify-between gap-2">
                        <span>
                          <span className="font-semibold">{s.userName}</span>
                          <span className="block text-sm text-ink-2">
                            {formatTime(s.startTime, timezone)} to {formatTime(s.endTime, timezone)}
                            , {titleCase(s.role).toLowerCase()}
                          </span>
                        </span>
                        {manage && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${s.userName}’s shift on ${formatDate(date)}`}
                            icon={<X aria-hidden className="size-4" />}
                            onClick={() => removeShift.mutate({ id: s.id })}
                          />
                        )}
                      </li>
                    ))}
                    {leave.map((u) => (
                      <li key={u.id} className="flex items-start justify-between gap-2">
                        <span>
                          <Badge tone="warn">{u.userName} on leave</Badge>
                          {u.reason && <span className="block text-sm text-ink-2">{u.reason}</span>}
                        </span>
                        {(manage || u.userId === userId) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${u.userName}’s leave`}
                            icon={<X aria-hidden className="size-4" />}
                            onClick={() => removeLeave.mutate({ id: u.id })}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
            {shifts.length === 0 && (
              <div className="md:col-span-2 xl:col-span-4">
                <EmptyState title="No shifts this week">
                  Online booking needs at least one rostered vet.
                </EmptyState>
              </div>
            )}
          </div>
        )}
      </QueryBoundary>
      {dialog?.kind === 'shift' && (
        <ShiftDialog date={dialog.date} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'leave' && <LeaveDialog today={today} onClose={() => setDialog(null)} />}
    </>
  );
}

function ShiftDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const toast = useToast();
  const staff = useGqlQuery(StaffDocument, { includeInactive: false });
  const f = useMutationForm({
    schema: shiftSchema,
    defaults: { userId: '', date, startTime: '08:00', endTime: '17:00', notes: '' },
    document: CreateShiftDocument,
    variables: (input) => ({ input }),
    invalidates: [RosterDocument],
    onDone: () => {
      toast.success('Shift added.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Add shift"
      footer={
        <Button type="submit" form="shift" loading={f.pending}>
          Add shift
        </Button>
      }
    >
      <form id="shift" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Select
          label="Person"
          placeholder="Choose a person"
          {...f.form.register('userId')}
          error={f.error('userId') && 'Choose a person.'}
          options={(staff.data?.staff ?? []).map((s) => ({ value: s.id, label: s.fullName }))}
        />
        <Input label="Date" type="date" {...f.form.register('date')} error={f.error('date')} />
        <div className="grid grid-cols-2 gap-5">
          <Input
            label="Starts"
            type="time"
            {...f.form.register('startTime')}
            error={f.error('startTime')}
          />
          <Input
            label="Ends"
            type="time"
            {...f.form.register('endTime')}
            error={f.error('endTime')}
          />
        </div>
      </form>
    </Modal>
  );
}

function LeaveDialog({ today, onClose }: { today: string; onClose: () => void }) {
  const { userId } = useSession();
  const can = useCan();
  const toast = useToast();
  const staff = useGqlQuery(
    StaffDocument,
    { includeInactive: false },
    { enabled: can('roster:manage') },
  );
  const f = useMutationForm({
    schema: unavailabilitySchema,
    defaults: { userId, from: today, to: today, reason: '' },
    document: AddUnavailabilityDocument,
    variables: (input) => ({ input }),
    invalidates: [RosterDocument],
    onDone: () => {
      toast.success('Leave added. These days cannot be booked online.');
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Add leave"
      footer={
        <Button type="submit" form="leave" loading={f.pending}>
          Add leave
        </Button>
      }
    >
      <form id="leave" noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        {can('roster:manage') && staff.data && (
          <Select
            label="Person"
            {...f.form.register('userId')}
            error={f.error('userId')}
            options={staff.data.staff.map((s) => ({ value: s.id, label: s.fullName }))}
          />
        )}
        <div className="grid grid-cols-2 gap-5">
          <Input
            label="First day"
            type="date"
            {...f.form.register('from')}
            error={f.error('from')}
          />
          <Input label="Last day" type="date" {...f.form.register('to')} error={f.error('to')} />
        </div>
        <Input label="Reason" optional {...f.form.register('reason')} error={f.error('reason')} />
      </form>
    </Modal>
  );
}
