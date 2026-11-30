'use client';
import { useSession } from '@vetos/auth/react';
import {
  AppointmentsDocument,
  AvailableSlotsDocument,
  CreateAppointmentDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import { Alert, Button, Checkbox, Input, Modal, Select, TextArea, useToast } from '@vetos/ui';
import {
  APPOINTMENT_DURATIONS,
  APPOINTMENT_TYPES,
  type AppointmentType,
  formatDateTime,
  formatTime,
  localDate,
  localTime,
  titleCase,
  zonedToUtc,
} from '@vetos/utils';
import { createAppointmentSchema } from '@vetos/validators';
import { useEffect, useState } from 'react';
import { PatientPicker, type PickedPatient } from '@/components/patient-picker';

interface Props {
  vets: readonly { id: string; name: string }[];
  date: string;
  startTime: string | null;
  vetId: string | null;
  patient: PickedPatient | null;
  onClose: () => void;
}

export function BookingDialog({
  vets,
  date: initialDate,
  startTime,
  vetId: initialVet,
  patient: initialPatient,
  onClose,
}: Props) {
  const { timezone } = useSession();
  const toast = useToast();
  const start = startTime ? new Date(startTime) : null;
  const [patient, setPatient] = useState<PickedPatient | null>(initialPatient);
  const [date, setDate] = useState(start ? localDate(start, timezone) : initialDate);
  const [time, setTime] = useState(start ? localTime(start, timezone) : '');
  const [repeats, setRepeats] = useState(false);
  const f = useMutationForm({
    schema: createAppointmentSchema,
    defaults: {
      patientId: initialPatient?.id ?? '',
      vetId: initialVet ?? '',
      type: 'consultation',
      startTime: '',
      endTime: '',
      reason: '',
      recurrence: null,
    },
    document: CreateAppointmentDocument,
    variables: (input) => ({ input }),
    invalidates: [AppointmentsDocument],
    onDone: ({ createAppointment: a }) => {
      toast.success(
        `${a.patient?.name ?? 'Appointment'} booked for ${formatDateTime(a.startTime, timezone)}.`,
      );
      onClose();
    },
  });
  const type = (f.form.watch('type') ?? 'consultation') as AppointmentType;
  const vetId = f.form.watch('vetId') ?? '';
  const duration = APPOINTMENT_DURATIONS[type];
  const slots = useGqlQuery(
    AvailableSlotsDocument,
    { date, type, ...(vetId ? { vetId } : {}) },
    { enabled: date !== '' && vetId !== '', keepPrevious: true },
  );
  const free = slots.data?.availableSlots ?? [];

  const { setValue } = f.form;
  useEffect(() => {
    if (!date || !time) return;
    const at = zonedToUtc(date, time, timezone);
    setValue('startTime', at.toISOString());
    setValue('endTime', new Date(at.getTime() + duration * 60_000).toISOString());
  }, [date, time, duration, timezone, setValue]);

  return (
    <Modal
      open
      onClose={onClose}
      title="New appointment"
      footer={
        <Button type="submit" form="booking" loading={f.pending}>
          Book appointment
        </Button>
      }
    >
      <form id="booking" noValidate className="flex flex-col gap-5" onSubmit={f.onSubmit}>
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <PatientPicker
          value={patient}
          error={f.error('patientId') && 'Choose a patient.'}
          onChange={(p) => {
            setPatient(p);
            setValue('patientId', p?.id ?? '', { shouldValidate: p !== null });
          }}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label="Type"
            {...f.form.register('type')}
            error={f.error('type')}
            options={APPOINTMENT_TYPES.map((t) => ({
              value: t,
              label: `${titleCase(t)}, ${APPOINTMENT_DURATIONS[t]} min`,
            }))}
          />
          <Select
            label="Vet"
            placeholder="Choose a vet"
            {...f.form.register('vetId')}
            error={f.error('vetId') && 'Choose a vet.'}
            options={vets.map((v) => ({ value: v.id, label: v.name }))}
          />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Input
            label="Start time"
            type="time"
            step={300}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            error={f.error('startTime') && (time ? f.error('startTime') : 'Choose a start time.')}
          />
        </div>
        {vetId && free.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Free times that day</legend>
            <div className="flex flex-wrap gap-2">
              {free.slice(0, 16).map((s) => {
                const t = localTime(new Date(s.startTime), timezone);
                return (
                  <Button
                    key={s.startTime}
                    size="sm"
                    variant={t === time ? 'primary' : 'secondary'}
                    aria-pressed={t === time}
                    onClick={() => setTime(t)}
                  >
                    {formatTime(s.startTime, timezone)}
                  </Button>
                );
              })}
            </div>
          </fieldset>
        )}
        {vetId && slots.data && free.length === 0 && (
          <p className="text-ink-2">
            This vet has no free rostered times that day. You can still enter a time.
          </p>
        )}
        <TextArea
          label="Reason"
          optional
          rows={2}
          {...f.form.register('reason')}
          error={f.error('reason')}
        />
        <Checkbox
          label="Repeat this appointment"
          checked={repeats}
          onChange={(e) => {
            setRepeats(e.target.checked);
            setValue(
              'recurrence',
              e.target.checked ? { unit: 'week', interval: 2, count: 3 } : null,
            );
          }}
        />
        {repeats && (
          <div className="grid gap-5 sm:grid-cols-3">
            <Input
              label="Every"
              type="number"
              min={1}
              max={52}
              {...f.form.register('recurrence.interval', { valueAsNumber: true })}
              error={f.error('recurrence.interval')}
            />
            <Select
              label="Unit"
              {...f.form.register('recurrence.unit')}
              options={[
                { value: 'day', label: 'Days' },
                { value: 'week', label: 'Weeks' },
                { value: 'month', label: 'Months' },
              ]}
            />
            <Input
              label="Visits in total"
              type="number"
              min={2}
              max={26}
              {...f.form.register('recurrence.count', { valueAsNumber: true })}
              error={f.error('recurrence.count')}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}
