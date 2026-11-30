'use client';
import { useSession } from '@vetos/auth/react';
import {
  BookAppointmentDocument,
  BookableSlotsDocument,
  BookableVetsDocument,
  MyAppointmentsDocument,
  PortalHomeDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  TextArea,
  buttonClass,
} from '@vetos/ui';
import {
  APPOINTMENT_TYPES,
  type AppointmentType,
  addDays,
  formatDateTime,
  formatTime,
  localDate,
  titleCase,
} from '@vetos/utils';
import { bookAppointmentSchema } from '@vetos/validators';
import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { QueryBoundary } from '@/components/common';

/** Emergencies and surgery are arranged by phone. */
const BOOKABLE = APPOINTMENT_TYPES.filter((t) => t !== 'emergency' && t !== 'surgery');

export function BookScreen() {
  const query = useGqlQuery(PortalHomeDocument, {});
  return (
    <div className="max-w-2xl">
      <QueryBoundary query={query}>
        {({ myPets, myClinic }) =>
          myPets.length === 0 ? (
            <>
              <PageHeader title="Book a visit" />
              <Card>
                <EmptyState
                  title="Add your pet first"
                  action={
                    <Link href="/pets/new" className={buttonClass()}>
                      Add a pet
                    </Link>
                  }
                >
                  We need to know who is coming in.
                </EmptyState>
              </Card>
            </>
          ) : (
            <BookingForm pets={myPets} clinicPhone={myClinic.phone} />
          )
        }
      </QueryBoundary>
    </div>
  );
}

function BookingForm({
  pets,
  clinicPhone,
}: {
  pets: readonly { id: string; name: string }[];
  clinicPhone: string | null;
}) {
  const { timezone } = useSession();
  const params = useSearchParams();
  const today = localDate(new Date(), timezone);
  const [date, setDate] = useState(addDays(today, 1));
  const vets = useGqlQuery(BookableVetsDocument, {});
  const f = useMutationForm({
    schema: bookAppointmentSchema,
    defaults: {
      patientId: params.get('pet') ?? pets[0]?.id ?? '',
      vetId: null,
      startTime: '',
      type: 'consultation',
      reason: '',
    },
    document: BookAppointmentDocument,
    variables: (input) => ({ input }),
    invalidates: [MyAppointmentsDocument, BookableSlotsDocument],
    onDone: ({ bookAppointment: b }) =>
      setDone({ startTime: b.startTime, vet: b.vet?.fullName ?? null }),
  });
  const [done, setDone] = useState<{ startTime: string; vet: string | null } | null>(null);
  const type = f.form.watch('type') as AppointmentType;
  const vetId = f.form.watch('vetId') ?? null;
  const startTime = f.form.watch('startTime');
  const slots = useGqlQuery(
    BookableSlotsDocument,
    { date, type, ...(vetId ? { vetId } : {}) },
    { enabled: date >= today },
  );

  // With "any vet", each time is offered once however many vets are free.
  const times = useMemo(
    () => [...new Map((slots.data?.bookableSlots ?? []).map((s) => [s.startTime, s])).values()],
    [slots.data],
  );

  if (done) {
    const pet = pets.find((p) => p.id === f.form.getValues('patientId'));
    return (
      <>
        <PageHeader title="You are booked in" />
        <Card className="flex flex-col items-start gap-4">
          <CircleCheck aria-hidden className="size-10 text-good" />
          <p className="text-lg">
            <strong>{pet?.name}</strong> will see {done.vet ?? 'the vet'} on{' '}
            <strong>{formatDateTime(done.startTime, timezone)}</strong>.
          </p>
          <p className="text-ink-2">We will remind you the day before and an hour before.</p>
          <Link href="/appointments" className={buttonClass()}>
            See my appointments
          </Link>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Book a visit" />
      {clinicPhone && (
        <Alert tone="warn" className="mb-6">
          Is it an emergency? Call{' '}
          <a className="font-semibold underline underline-offset-4" href={`tel:${clinicPhone}`}>
            {clinicPhone}
          </a>{' '}
          now.
        </Alert>
      )}
      <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-6">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <Card className="grid gap-5 sm:grid-cols-2">
          <Select
            label="Who is coming in?"
            {...f.form.register('patientId')}
            error={f.error('patientId')}
            options={pets.map((p) => ({ value: p.id, label: p.name }))}
          />
          <Select
            label="What for?"
            {...f.form.register('type', { onChange: () => f.form.setValue('startTime', '') })}
            error={f.error('type')}
            options={BOOKABLE.map((t) => ({ value: t, label: titleCase(t) }))}
          />
          <Select
            label="Vet"
            value={vetId ?? ''}
            placeholder="Any available vet"
            onChange={(e) => {
              f.form.setValue('vetId', e.target.value || null);
              f.form.setValue('startTime', '');
            }}
            options={(vets.data?.bookableVets ?? []).map((v) => ({
              value: v.id,
              label: v.fullName,
            }))}
          />
          <Input
            label="Date"
            type="date"
            min={today}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              f.form.setValue('startTime', '');
            }}
          />
          <TextArea
            label="Anything the vet should know?"
            optional
            rows={3}
            className="sm:col-span-2"
            {...f.form.register('reason')}
            error={f.error('reason')}
          />
        </Card>
        <fieldset>
          <legend className="mb-3 text-lg font-semibold">Choose a time</legend>
          {slots.isLoading ? (
            <LoadingState rows={2} label="Loading times" />
          ) : times.length === 0 ? (
            <Card>
              <p>No times are free that day.</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => setDate(addDays(date, 1))}
              >
                Try the next day
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
              {times.map((s) => (
                <Button
                  key={s.startTime}
                  variant={s.startTime === startTime ? 'primary' : 'secondary'}
                  aria-pressed={s.startTime === startTime}
                  onClick={() =>
                    f.form.setValue('startTime', s.startTime, { shouldValidate: true })
                  }
                >
                  {formatTime(s.startTime, timezone)}
                </Button>
              ))}
            </div>
          )}
          <p aria-live="polite" className="mt-2 text-bad">
            {f.error('startTime') && (startTime ? f.error('startTime') : 'Choose a time.')}
          </p>
        </fieldset>
        <Button type="submit" loading={f.pending} className="self-start">
          {startTime ? `Book ${formatDateTime(startTime, timezone)}` : 'Book visit'}
        </Button>
      </form>
    </>
  );
}
