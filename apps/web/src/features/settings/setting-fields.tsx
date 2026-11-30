'use client';
import { Checkbox, Input } from '@vetos/ui';
import { DEFAULT_SETTINGS, type ClinicSettings } from '@vetos/utils';

type SimpleKey = Exclude<keyof ClinicSettings, 'openingHours' | 'currency'>;

export interface SettingField {
  key: SimpleKey;
  label: string;
  kind: 'number' | 'boolean' | 'percent';
  unit?: string;
  fallback: number | boolean;
}

const field = (
  key: SimpleKey,
  label: string,
  kind: SettingField['kind'],
  unit?: string,
): SettingField => ({
  key,
  label,
  kind,
  fallback: DEFAULT_SETTINGS[key],
  ...(unit ? { unit } : {}),
});

export const SETTING_FIELDS: SettingField[] = [
  field('slotMinutes', 'Time between online booking slots', 'number', 'minutes'),
  field('bookingLeadHours', 'Shortest notice for online bookings', 'number', 'hours'),
  field('bookingHorizonDays', 'How far ahead owners can book', 'number', 'days'),
  field('invoiceDueDays', 'Invoice payment terms', 'number', 'days'),
  field('taxRateBp', 'GST rate', 'percent', '%'),
  field('reminders24h', 'Send reminders 24 hours before', 'boolean'),
  field('reminders1h', 'Send reminders 1 hour before', 'boolean'),
  field('mandatoryDiagnosis', 'Require a diagnosis for every visit', 'boolean'),
  field('mandatoryConsentForm', 'Require a consent form for surgery', 'boolean'),
  field('singleSession', 'Allow one signed-in device per person', 'boolean'),
  field('retentionYears', 'Keep records for', 'number', 'years'),
];

export function SettingControl({
  field: f,
  value,
  onChange,
  disabled,
}: {
  field: SettingField;
  value: unknown;
  onChange: (v: number | boolean) => void;
  disabled?: boolean;
}) {
  if (f.kind === 'boolean')
    return (
      <Checkbox
        className="w-52"
        label="On"
        checked={value === true}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={`${f.label}: on`}
      />
    );
  const scale = f.kind === 'percent' ? 100 : 1;
  return (
    <span className="flex w-52 items-center gap-2">
      <Input
        label={f.label}
        hideLabel
        type="number"
        disabled={disabled}
        className="w-28"
        value={typeof value === 'number' && !Number.isNaN(value) ? String(value / scale) : ''}
        onChange={(e) => onChange(Math.round(e.target.valueAsNumber * scale))}
      />
      <span className="w-20 text-ink-2">{f.unit}</span>
    </span>
  );
}
