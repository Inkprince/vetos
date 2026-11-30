'use client';
import {
  type ClinicSettingsQuery,
  ClinicSettingsDocument,
  UpdateClinicDocument,
  UpdateClinicSettingsDocument,
} from '@vetos/graphql-schema';
import { useGqlMutation, useGqlQuery, useMutationForm } from '@vetos/graphql-schema/react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Input,
  PageHeader,
  Select,
  TabGroup,
  useToast,
} from '@vetos/ui';
import type { DayHours, SettingKey } from '@vetos/utils';
import { clinicSettingsSchema, toFieldErrors, updateTenantSchema } from '@vetos/validators';
import { useState } from 'react';
import { QueryBoundary, errorMessage, useUrlState } from '@/components/common';
import { TIMEZONES } from '@/features/group/clinics-screen';
import { SETTING_FIELDS, SettingControl } from './setting-fields';

type Data = ClinicSettingsQuery;

export function ClinicSettingsScreen() {
  const url = useUrlState();
  const query = useGqlQuery(ClinicSettingsDocument, {});
  return (
    <div className="max-w-3xl">
      <PageHeader title="Clinic settings" />
      <QueryBoundary query={query}>
        {(data) => (
          <TabGroup
            label="Clinic settings"
            value={url.get('tab') ?? 'details'}
            onChange={(tab) => url.set({ tab })}
            tabs={[
              {
                id: 'details',
                label: 'Details and branding',
                content: <DetailsForm data={data} />,
              },
              { id: 'hours', label: 'Opening hours', content: <HoursForm data={data} /> },
              { id: 'rules', label: 'Rules', content: <RulesForm data={data} /> },
            ]}
          />
        )}
      </QueryBoundary>
    </div>
  );
}

function DetailsForm({ data: { clinic: c } }: { data: Data }) {
  const toast = useToast();
  const f = useMutationForm({
    schema: updateTenantSchema,
    defaults: {
      name: c.name,
      timezone: c.timezone,
      phone: c.phone,
      address: c.address ?? '',
      branding: {
        primaryColour: c.branding.primaryColour,
        logoUrl: c.branding.logoUrl ?? '',
        tagline: c.branding.tagline ?? '',
      },
    },
    document: UpdateClinicDocument,
    variables: (input) => ({ input }),
    invalidates: [ClinicSettingsDocument],
    onDone: () => {
      toast.success('Clinic details saved.');
      // The colour is applied by the server layout.
      window.location.reload();
    },
  });
  return (
    <Card>
      <form noValidate onSubmit={f.onSubmit} className="flex flex-col gap-5">
        {f.formError && <Alert tone="bad">{f.formError}</Alert>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Clinic name" {...f.form.register('name')} error={f.error('name')} />
          <Select
            label="Timezone"
            {...f.form.register('timezone')}
            options={TIMEZONES.map((t) => ({ value: t, label: t }))}
            error={f.error('timezone')}
          />
          <Input
            label="Phone"
            type="tel"
            optional
            {...f.form.register('phone', { setValueAs: (v: string | null) => v || null })}
            error={f.error('phone')}
          />
          <Input
            label="Address"
            optional
            {...f.form.register('address')}
            error={f.error('address')}
          />
          <Input
            label="Brand colour"
            type="color"
            hint="Adjusted automatically so text stays readable"
            {...f.form.register('branding.primaryColour')}
            error={f.error('branding.primaryColour')}
          />
          <Input
            label="Logo address"
            optional
            placeholder="https://"
            {...f.form.register('branding.logoUrl')}
            error={f.error('branding.logoUrl')}
          />
          <Input
            label="Tagline"
            optional
            className="sm:col-span-2"
            {...f.form.register('branding.tagline')}
            error={f.error('branding.tagline')}
          />
        </div>
        <Button type="submit" loading={f.pending} className="self-start">
          Save details
        </Button>
      </form>
    </Card>
  );
}

const settingOf = (data: Data, key: string) => data.clinicSettings.find((s) => s.key === key);

function useSaveSettings(done: string) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const mutation = useGqlMutation(UpdateClinicSettingsDocument, {
    invalidates: [ClinicSettingsDocument],
    onSuccess: () => toast.success(done),
    onError: (e) => setError(errorMessage(e)),
  });
  const save = (values: Record<string, unknown>, reset: SettingKey[] = []) => {
    const parsed = clinicSettingsSchema.safeParse(values);
    if (!parsed.success)
      return setError(toFieldErrors(parsed.error)[0]?.message ?? 'Check the values.');
    setError(null);
    return mutation.mutate({ values: parsed.data, reset });
  };
  return { save, error, pending: mutation.isPending };
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function HoursForm({ data }: { data: Data }) {
  const setting = settingOf(data, 'openingHours');
  const [hours, setHours] = useState<(DayHours | null)[]>(
    () => (setting?.value ?? []) as (DayHours | null)[],
  );
  const { save, error, pending } = useSaveSettings('Opening hours saved.');
  const update = (day: number, value: DayHours | null) =>
    setHours((h) => h.map((x, i) => (i === day ? value : x)));
  if (setting?.locked)
    return (
      <Alert title="Managed by your group">
        Opening hours are set for every clinic by your group.
      </Alert>
    );
  return (
    <Card>
      {error && (
        <Alert tone="bad" className="mb-4">
          {error}
        </Alert>
      )}
      <ul className="flex flex-col gap-3">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const h = hours[day] ?? null;
          return (
            <li key={day} className="flex min-h-11 flex-wrap items-center gap-4">
              <Checkbox
                className="w-36"
                label={DAYS[day]}
                checked={h !== null}
                onChange={(e) =>
                  update(day, e.target.checked ? { open: '08:00', close: '18:00' } : null)
                }
              />
              {h ? (
                <span className="flex flex-wrap items-center gap-2">
                  <Input
                    label={`${DAYS[day]} opens`}
                    hideLabel
                    type="time"
                    value={h.open}
                    onChange={(e) => update(day, { ...h, open: e.target.value })}
                  />
                  <span className="text-ink-2">to</span>
                  <Input
                    label={`${DAYS[day]} closes`}
                    hideLabel
                    type="time"
                    value={h.close}
                    onChange={(e) => update(day, { ...h, close: e.target.value })}
                  />
                </span>
              ) : (
                <span className="text-ink-2">Closed</span>
              )}
            </li>
          );
        })}
      </ul>
      <Button className="mt-5" loading={pending} onClick={() => save({ openingHours: hours })}>
        Save hours
      </Button>
    </Card>
  );
}

function RulesForm({ data }: { data: Data }) {
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const { save, error, pending } = useSaveSettings('Rules saved.');
  return (
    <Card className="p-0">
      {error && (
        <Alert tone="bad" className="m-5">
          {error}
        </Alert>
      )}
      <ul>
        {SETTING_FIELDS.map((field) => {
          const s = settingOf(data, field.key);
          const value = edits[field.key] ?? s?.value;
          return (
            <li
              key={field.key}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-5 py-4"
            >
              <div className="min-w-60 flex-1">
                <p className="font-semibold">{field.label}</p>
                <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                  {s?.locked ? (
                    <Badge tone="info">Managed by your group</Badge>
                  ) : s?.source === 'clinic' ? (
                    'Set by this clinic'
                  ) : s?.source === 'group' ? (
                    'From your group'
                  ) : (
                    'VetOS default'
                  )}
                  {s?.source === 'clinic' && !s.locked && (
                    <Button size="sm" variant="ghost" onClick={() => save({}, [field.key])}>
                      Use group value
                    </Button>
                  )}
                </p>
              </div>
              <SettingControl
                field={field}
                value={value}
                disabled={s?.locked ?? false}
                onChange={(v) => setEdits((e) => ({ ...e, [field.key]: v }))}
              />
            </li>
          );
        })}
      </ul>
      <div className="p-5">
        <Button
          loading={pending}
          disabled={Object.keys(edits).length === 0}
          onClick={() => save(edits)}
        >
          Save rules
        </Button>
      </div>
    </Card>
  );
}
