'use client';
import {
  type ServiceItemsQuery,
  AppointmentDocument,
  AppointmentsDocument,
  CreateMedicalRecordDocument,
  MedicalHistoryDocument,
  PatientDocument,
  PatientTimelineDocument,
  ServiceItemsDocument,
  TreatmentTemplatesDocument,
} from '@vetos/graphql-schema';
import { useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  AllergyNotice,
  Button,
  Card,
  Input,
  PageHeader,
  Select,
  TextArea,
  useToast,
} from '@vetos/ui';
import { formatMoney, parseMoney, titleCase } from '@vetos/utils';
import { createMedicalRecordSchema, treatmentSchema } from '@vetos/validators';
import { Mic, Plus, Square, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useFieldArray } from 'react-hook-form';
import { z } from 'zod';
import { BackLink, QueryBoundary } from '@/components/common';
import { useDictation } from './use-dictation';

const templateTreatments = z.array(treatmentSchema).catch([]);

export function VisitScreen({ id }: { id: string }) {
  const appointmentId = useSearchParams().get('appointment');
  const query = useGqlQuery(PatientDocument, { id });
  return (
    <QueryBoundary query={query}>
      {({ patient }) => (
        <div className="max-w-4xl">
          <PageHeader
            title={`Visit notes for ${patient.name}`}
            back={<BackLink href={`/patients/${id}`}>{patient.name}</BackLink>}
          />
          {patient.allergies.length > 0 && (
            <AllergyNotice allergies={patient.allergies} className="mb-5 text-base" />
          )}
          <VisitForm patientId={id} appointmentId={appointmentId} weightKg={patient.weightKg} />
        </div>
      )}
    </QueryBoundary>
  );
}

function VisitForm({
  patientId,
  appointmentId,
  weightKg,
}: {
  patientId: string;
  appointmentId: string | null;
  weightKg: number | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const templates = useGqlQuery(TreatmentTemplatesDocument, {});
  const services = useGqlQuery(ServiceItemsDocument, { includeInactive: false });
  const f = useMutationForm({
    schema: createMedicalRecordSchema,
    defaults: {
      appointmentId,
      patientId,
      kind: 'consultation',
      notes: '',
      diagnosis: '',
      visitSummary: '',
      weightKg,
      treatments: [],
    },
    document: CreateMedicalRecordDocument,
    variables: (input) => ({ input }),
    invalidates: [
      PatientDocument,
      MedicalHistoryDocument,
      PatientTimelineDocument,
      AppointmentDocument,
      AppointmentsDocument,
    ],
    onDone: () => {
      toast.success('Visit notes saved.');
      router.push(`/patients/${patientId}`);
    },
  });
  const treatments = useFieldArray({ control: f.form.control, name: 'treatments' });
  const dictation = useDictation((text) => {
    const now = f.form.getValues('notes');
    f.form.setValue('notes', now ? `${now} ${text}` : text, { shouldDirty: true });
  });

  /** One click fills the form; everything stays editable for this patient. */
  const applyTemplate = (templateId: string) => {
    const t = templates.data?.treatmentTemplates.find((x) => x.id === templateId);
    if (!t) return;
    const now = f.form.getValues();
    if (t.notes) f.form.setValue('notes', now.notes ? `${now.notes}\n\n${t.notes}` : t.notes);
    if (t.diagnosis && !now.diagnosis) f.form.setValue('diagnosis', t.diagnosis);
    treatments.append(templateTreatments.parse(t.treatments));
  };

  return (
    <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-6">
      {f.formError && <Alert tone="bad">{f.formError}</Alert>}
      <Card as="section" className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-3">
          <Select
            label="Use a template"
            optional
            value=""
            placeholder="Choose a template"
            onChange={(e) => applyTemplate(e.target.value)}
            options={(templates.data?.treatmentTemplates ?? []).map((t) => ({
              value: t.id,
              label: t.name,
            }))}
          />
          <Select
            label="Kind of visit"
            {...f.form.register('kind')}
            error={f.error('kind')}
            options={['consultation', 'follow_up', 'surgery', 'note'].map((k) => ({
              value: k,
              label: titleCase(k),
            }))}
          />
          <Input
            label="Weight (kg)"
            optional
            type="number"
            step="0.01"
            inputMode="decimal"
            {...f.form.register('weightKg', {
              setValueAs: (v) => (v === '' || v === null ? null : Number(v)),
            })}
            error={f.error('weightKg')}
          />
        </div>
        <TextArea
          label="Clinical notes"
          hint="Only your clinic team can see these"
          rows={8}
          {...f.form.register('notes')}
          error={f.error('notes')}
        />
        {dictation.supported && (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            aria-pressed={dictation.listening}
            onClick={dictation.toggle}
            icon={
              dictation.listening ? (
                <Square aria-hidden className="size-4" />
              ) : (
                <Mic aria-hidden className="size-4" />
              )
            }
          >
            {dictation.listening ? 'Stop dictating' : 'Dictate notes'}
          </Button>
        )}
        <Input label="Diagnosis" {...f.form.register('diagnosis')} error={f.error('diagnosis')} />
        <TextArea
          label="Summary for the owner"
          optional
          hint="The owner reads this in their portal"
          rows={3}
          {...f.form.register('visitSummary')}
          error={f.error('visitSummary')}
        />
      </Card>

      <Card as="section">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Treatments</h2>
          <AddTreatment
            services={services.data?.serviceItems ?? []}
            onAdd={(t) => treatments.append(t)}
          />
        </div>
        {treatments.fields.length === 0 ? (
          <p className="text-ink-2">
            No treatments yet. Without any, the standard consultation fee is billed.
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {treatments.fields.map((field, i) => (
              <li
                key={field.id}
                className="grid gap-3 rounded-control border border-line p-4 sm:grid-cols-[2fr_1fr_6rem_8rem_auto] sm:items-end"
              >
                <Input
                  label="Treatment"
                  {...f.form.register(`treatments.${i}.name`)}
                  error={f.error(`treatments.${i}.name`)}
                />
                <Input label="Dosage" optional {...f.form.register(`treatments.${i}.dosage`)} />
                <Input
                  label="Quantity"
                  type="number"
                  step="0.5"
                  {...f.form.register(`treatments.${i}.quantity`, { valueAsNumber: true })}
                  error={f.error(`treatments.${i}.quantity`)}
                />
                <MoneyInput
                  label="Price"
                  cents={f.form.watch(`treatments.${i}.costCents`)}
                  onChange={(c) => f.form.setValue(`treatments.${i}.costCents`, c)}
                  error={f.error(`treatments.${i}.costCents`)}
                />
                <Button
                  variant="ghost"
                  aria-label={`Remove ${field.name || 'treatment'}`}
                  icon={<Trash2 aria-hidden className="size-5" />}
                  onClick={() => treatments.remove(i)}
                />
                <Input
                  label="Instructions for the owner"
                  optional
                  className="sm:col-span-4"
                  {...f.form.register(`treatments.${i}.instructions`)}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Button type="submit" loading={f.pending} className="self-start">
        Save visit notes
      </Button>
    </form>
  );
}

type ServiceItem = ServiceItemsQuery['serviceItems'][number];

function AddTreatment({
  services,
  onAdd,
}: {
  services: readonly ServiceItem[];
  onAdd: (t: z.input<typeof treatmentSchema>) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Select
        label="Add from the price list"
        hideLabel
        value=""
        placeholder="Add from price list"
        className="w-64"
        onChange={(e) => {
          const s = services.find((x) => x.id === e.target.value);
          if (s)
            onAdd({
              name: s.name,
              costCents: s.unitPriceCents,
              quantity: 1,
              serviceItemId: s.id,
              dosage: '',
              instructions: '',
            });
        }}
        options={services.map((s) => ({
          value: s.id,
          label: `${s.name}, ${formatMoney(s.unitPriceCents)}`,
        }))}
      />
      <Button
        variant="secondary"
        icon={<Plus aria-hidden className="size-5" />}
        onClick={() => onAdd({ name: '', costCents: 0, quantity: 1, dosage: '', instructions: '' })}
      >
        Add other
      </Button>
    </div>
  );
}

/** Dollars on screen, cents in the form. Accepts "$12", "12.5" and "1,200". */
export function MoneyInput({
  label,
  cents,
  onChange,
  error,
  hint,
}: {
  label: string;
  cents: number | undefined;
  onChange: (cents: number) => void;
  error?: string | undefined;
  hint?: string;
}) {
  const [text, setText] = useState(cents === undefined ? '' : (cents / 100).toFixed(2));
  const invalid = text.trim() !== '' && parseMoney(text) === null;
  return (
    <Input
      label={label}
      inputMode="decimal"
      value={text}
      {...(hint ? { hint } : {})}
      error={invalid ? 'Enter an amount such as 49.50.' : error}
      onChange={(e) => {
        setText(e.target.value);
        // NaN fails the shared schema, so an unreadable amount can never be submitted as zero.
        onChange(parseMoney(e.target.value) ?? Number.NaN);
      }}
    />
  );
}
