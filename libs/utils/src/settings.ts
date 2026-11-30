/**
 * Group-level settings cascade to every clinic. A clinic override wins unless the group has locked
 * that key. Both sides are partial JSON documents; DEFAULT_SETTINGS supplies every missing key.
 */
export interface DayHours {
  open: string;
  close: string;
}

export interface ClinicSettings {
  /** Index 0 = Sunday; null means closed. */
  openingHours: (DayHours | null)[];
  slotMinutes: number;
  bookingLeadHours: number;
  bookingHorizonDays: number;
  invoiceDueDays: number;
  taxRateBp: number;
  currency: string;
  mandatoryDiagnosis: boolean;
  mandatoryConsentForm: boolean;
  singleSession: boolean;
  retentionYears: number;
  reminders24h: boolean;
  reminders1h: boolean;
}

const weekdays: DayHours = { open: '08:00', close: '18:00' };

export const DEFAULT_SETTINGS: ClinicSettings = {
  openingHours: [
    null,
    weekdays,
    weekdays,
    weekdays,
    weekdays,
    weekdays,
    { open: '09:00', close: '13:00' },
  ],
  slotMinutes: 30,
  bookingLeadHours: 2,
  bookingHorizonDays: 60,
  invoiceDueDays: 14,
  taxRateBp: 1000,
  currency: 'AUD',
  mandatoryDiagnosis: false,
  mandatoryConsentForm: false,
  singleSession: false,
  retentionYears: 7,
  reminders24h: true,
  reminders1h: true,
};

export type SettingKey = keyof ClinicSettings;

export interface GroupSettings {
  values?: Partial<ClinicSettings>;
  locked?: SettingKey[];
}

export function resolveSettings(
  group: GroupSettings | null | undefined,
  tenant: Partial<ClinicSettings> | null | undefined,
): ClinicSettings {
  const resolved: ClinicSettings = { ...DEFAULT_SETTINGS, ...(group?.values ?? {}) };
  const locked = new Set<string>(group?.locked ?? []);
  for (const [key, value] of Object.entries(tenant ?? {})) {
    if (key in DEFAULT_SETTINGS && value !== undefined && !locked.has(key)) {
      Object.assign(resolved, { [key]: value });
    }
  }
  return resolved;
}

export type SettingSource = 'default' | 'group' | 'clinic';

export function settingSource(
  key: SettingKey,
  group: GroupSettings | null | undefined,
  tenant: Partial<ClinicSettings> | null | undefined,
): SettingSource {
  const locked = group?.locked?.includes(key) ?? false;
  if (!locked && tenant?.[key] !== undefined) return 'clinic';
  return group?.values?.[key] !== undefined ? 'group' : 'default';
}
