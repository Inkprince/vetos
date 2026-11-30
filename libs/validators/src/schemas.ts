import {
  APPOINTMENT_TYPES,
  NOTIFICATION_CHANNELS,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  SPECIES,
} from '@vetos/utils';
import { z } from 'zod';
import {
  cents,
  email,
  isoDate,
  isoDateTime,
  localTime,
  optionalText,
  phone,
  positiveCents,
  requiredText,
  uuid,
} from './common';

/* ---------------------------------- Patients and owners ---------------------------------- */

const microchip = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{9,15}$/.test(v), 'A microchip number has 9 to 15 digits.');

const patientFields = {
  name: requiredText('Name', 80),
  species: z.enum(SPECIES, 'Choose a species.'),
  breed: optionalText(80),
  sex: z.enum(['male', 'female', 'unknown']),
  desexed: z.boolean(),
  dob: isoDate
    .nullish()
    .or(z.literal('').transform(() => null))
    .transform((v) => v ?? null)
    .refine(
      (v) => v === null || Date.parse(v) <= Date.now(),
      'Date of birth cannot be in the future.',
    ),
  weightKg: z
    .number('Enter a weight in kilograms.')
    .positive('Weight must be more than zero.')
    .max(2000, 'Check the weight.')
    .nullish()
    .transform((v) => v ?? null),
  microchip,
  colour: optionalText(60),
  allergies: z.array(requiredText('Allergy', 80)).max(30, 'List up to 30 allergies.'),
};

/**
 * Defaults belong to creation only. `.partial()` keeps them, so an update schema built from fields
 * with defaults would reset every field the caller left out, allergies included.
 */
const creationDefaults = {
  sex: patientFields.sex.default('unknown'),
  desexed: patientFields.desexed.default(false),
  allergies: patientFields.allergies.default([]),
};

export const createPatientSchema = z.object({
  ownerId: uuid,
  ...patientFields,
  ...creationDefaults,
});
export const updatePatientSchema = z.object(patientFields).partial();
/** Pet owners describe their pet; clinical fields such as allergies stay with the clinic. */
export const petProfileSchema = z
  .object({ ...patientFields, ...creationDefaults })
  .omit({ allergies: true });
export const updatePetProfileSchema = z.object(patientFields).omit({ allergies: true }).partial();

export const ownerSchema = z.object({
  fullName: requiredText('Full name', 120),
  email,
  phone,
  address: optionalText(300),
});

/* ------------------------------------- Appointments -------------------------------------- */

export const timeSlotSchema = z
  .object({ startTime: isoDateTime, endTime: isoDateTime, vetId: uuid.nullish() })
  .refine((v) => Date.parse(v.endTime) > Date.parse(v.startTime), {
    path: ['endTime'],
    message: 'End time must be after the start time.',
  })
  .refine((v) => Date.parse(v.endTime) - Date.parse(v.startTime) <= 8 * 3_600_000, {
    path: ['endTime'],
    message: 'An appointment can be 8 hours at most.',
  });

export const recurrenceSchema = z.object({
  unit: z.enum(['day', 'week', 'month']),
  interval: z.number().int().min(1).max(52),
  count: z.number().int().min(2, 'Repeat at least twice.').max(26, 'Repeat up to 26 times.'),
});

export const createAppointmentSchema = z
  .object({
    patientId: uuid,
    vetId: uuid,
    startTime: isoDateTime,
    endTime: isoDateTime,
    type: z.enum(APPOINTMENT_TYPES, 'Choose an appointment type.'),
    reason: optionalText(500),
    recurrence: recurrenceSchema.nullish(),
  })
  .refine((v) => Date.parse(v.endTime) > Date.parse(v.startTime), {
    path: ['endTime'],
    message: 'End time must be after the start time.',
  })
  .refine((v) => Date.parse(v.endTime) - Date.parse(v.startTime) <= 8 * 3_600_000, {
    path: ['endTime'],
    message: 'An appointment can be 8 hours at most.',
  });

export const bookAppointmentSchema = z.object({
  patientId: uuid,
  /** Null means "any available vet". */
  vetId: uuid.nullish(),
  startTime: isoDateTime,
  type: z.enum(APPOINTMENT_TYPES, 'Choose an appointment type.'),
  reason: optionalText(500),
});

export const walkInSchema = z.object({
  patientId: uuid,
  reason: requiredText('Reason', 300),
  priority: z.enum(['routine', 'urgent', 'emergency']).default('routine'),
});

/* ------------------------------------ Medical records ------------------------------------ */

export const treatmentSchema = z.object({
  name: requiredText('Treatment', 120),
  dosage: optionalText(120),
  instructions: optionalText(500),
  quantity: z.number().positive('Quantity must be more than zero.').max(1000).default(1),
  costCents: cents,
  serviceItemId: uuid.nullish(),
});

export const createMedicalRecordSchema = z.object({
  appointmentId: uuid.nullish(),
  patientId: uuid,
  kind: z.enum(['consultation', 'surgery', 'follow_up', 'note']).default('consultation'),
  notes: requiredText('Notes', 20_000),
  diagnosis: optionalText(2000),
  visitSummary: optionalText(5000),
  weightKg: z.number().positive('Weight must be more than zero.').max(2000).nullish(),
  treatments: z.array(treatmentSchema).max(50).default([]),
});

export const labResultSchema = z.object({
  patientId: uuid,
  recordId: uuid.nullish(),
  testName: requiredText('Test name', 120),
  resultValue: requiredText('Result', 200),
  unit: optionalText(30),
  referenceRange: optionalText(60),
  flag: z.enum(['normal', 'low', 'high', 'critical']).default('normal'),
  collectedOn: isoDate,
});

export const vaccinationSchema = z
  .object({
    patientId: uuid,
    vaccine: requiredText('Vaccine', 120),
    batchNumber: optionalText(60),
    administeredOn: isoDate,
    dueOn: isoDate.nullish().or(z.literal('').transform(() => null)),
  })
  .refine((v) => !v.dueOn || v.dueOn > v.administeredOn, {
    path: ['dueOn'],
    message: 'The booster date must be after the date given.',
  });

export const treatmentTemplateSchema = z.object({
  name: requiredText('Template name', 120),
  notes: optionalText(5000),
  diagnosis: optionalText(2000),
  treatments: z.array(treatmentSchema).min(1, 'Add at least one treatment.').max(30),
});

export const ALLOWED_UPLOADS = {
  'application/pdf': 25_000_000,
  'image/jpeg': 25_000_000,
  'image/png': 25_000_000,
  'image/webp': 25_000_000,
  'application/dicom': 100_000_000,
} as const;

export const uploadSchema = z
  .object({
    patientId: uuid,
    recordId: uuid.nullish(),
    category: z.enum(['xray', 'lab_report', 'referral', 'photo', 'consent', 'other']),
    fileName: requiredText('File name', 200).refine(
      // eslint-disable-next-line no-control-regex
      (v) => !/[\\/\u0000-\u001f]/.test(v),
      'File name contains characters that are not allowed.',
    ),
    fileType: z.enum(
      Object.keys(ALLOWED_UPLOADS) as [keyof typeof ALLOWED_UPLOADS],
      'Upload a PDF, JPEG, PNG, WebP or DICOM file.',
    ),
    sizeBytes: z.number().int().positive('The file is empty.'),
  })
  .refine((v) => v.sizeBytes <= ALLOWED_UPLOADS[v.fileType], {
    path: ['sizeBytes'],
    message: 'The file is too large.',
  });

/* ---------------------------------------- Billing ---------------------------------------- */

export const paymentSchema = z.object({
  amountCents: positiveCents,
  method: z.enum(PAYMENT_METHODS, 'Choose a payment method.'),
  kind: z.enum(PAYMENT_KINDS).default('payment'),
  reference: optionalText(120),
  /** The same key submitted twice records one payment. */
  idempotencyKey: requiredText('Idempotency key', 80),
});

export const paymentPlanSchema = z.object({
  invoiceId: uuid,
  instalments: z.number().int().min(2, 'A plan needs at least 2 instalments.').max(12),
  firstDueDate: isoDate,
  intervalWeeks: z.number().int().min(1).max(8),
});

export const serviceItemSchema = z.object({
  code: requiredText('Code', 30),
  name: requiredText('Name', 120),
  category: requiredText('Category', 60),
  unitPriceCents: cents,
  taxRateBp: z.number().int().min(0).max(10_000),
  active: z.boolean().default(true),
});

/* ----------------------------------- Staff and rostering --------------------------------- */

export const STAFF_ROLES = ['clinic_admin', 'vet', 'nurse', 'receptionist'] as const;

export const staffSchema = z.object({
  fullName: requiredText('Full name', 120),
  email,
  role: z.enum(STAFF_ROLES, 'Choose a role.'),
  title: optionalText(80),
  qualifications: z.array(requiredText('Qualification', 120)).max(20).default([]),
  shiftPreferences: optionalText(300),
  assignedTenantIds: z.array(uuid).max(50).default([]),
});

export const shiftSchema = z
  .object({
    userId: uuid,
    date: isoDate,
    startTime: localTime,
    endTime: localTime,
    notes: optionalText(200),
  })
  .refine((v) => v.endTime > v.startTime, {
    path: ['endTime'],
    message: 'A shift must end after it starts.',
  });

export const unavailabilitySchema = z
  .object({ userId: uuid.nullish(), from: isoDate, to: isoDate, reason: optionalText(200) })
  .refine((v) => v.to >= v.from, {
    path: ['to'],
    message: 'End date must be on or after the start date.',
  });

/* ----------------------------------- Messaging and alerts -------------------------------- */

export const messageSchema = z.object({
  threadId: uuid.nullish(),
  ownerId: uuid.nullish(),
  subject: optionalText(120),
  body: requiredText('Message', 4000),
});

export const notificationPreferenceSchema = z.object({
  type: requiredText('Type', 60),
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)).max(3),
});

/* ----------------------------------- Tenants and settings -------------------------------- */

const hexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Enter a colour such as #1a6b5c.');

export const brandingSchema = z.object({
  primaryColour: hexColour,
  logoUrl: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^https:\/\//.test(v), 'The logo must be an https:// address.'),
  tagline: optionalText(120),
});

export const createTenantSchema = z.object({
  name: requiredText('Clinic name', 120),
  slug: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/,
      'Use 3 to 40 lowercase letters, numbers or hyphens.',
    ),
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-AU', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Choose a valid timezone.'),
  phone: phone.nullish(),
  address: optionalText(300),
  branding: brandingSchema.optional(),
});

export const updateTenantSchema = createTenantSchema.omit({ slug: true }).partial();

const dayHours = z
  .object({ open: localTime, close: localTime })
  .refine((v) => v.close > v.open, {
    path: ['close'],
    message: 'Closing time must be after opening time.',
  })
  .nullable();

export const clinicSettingsSchema = z
  .object({
    openingHours: z.array(dayHours).length(7),
    slotMinutes: z.number().int().min(5).max(120),
    bookingLeadHours: z.number().int().min(0).max(168),
    bookingHorizonDays: z.number().int().min(1).max(365),
    invoiceDueDays: z.number().int().min(0).max(90),
    taxRateBp: z.number().int().min(0).max(10_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    mandatoryDiagnosis: z.boolean(),
    mandatoryConsentForm: z.boolean(),
    singleSession: z.boolean(),
    retentionYears: z.number().int().min(1).max(30),
    reminders24h: z.boolean(),
    reminders1h: z.boolean(),
  })
  .partial()
  .strict();

export const groupSettingsSchema = z.object({
  values: clinicSettingsSchema.default({}),
  locked: z.array(clinicSettingsSchema.keyof()).default([]),
});

export const reportRequestSchema = z
  .object({
    kind: z.enum(['revenue', 'appointments', 'outstanding', 'staff_utilisation']),
    format: z.enum(['csv', 'pdf']),
    from: isoDate,
    to: isoDate,
    tenantIds: z.array(uuid).max(100).nullish(),
  })
  .refine((v) => v.from <= v.to, {
    path: ['to'],
    message: 'End date must be on or after the start date.',
  });

export type CreatePatientInput = z.infer<typeof createPatientSchema>;
export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;
export type PetProfileInput = z.infer<typeof petProfileSchema>;
export type UpdatePetProfileInput = z.infer<typeof updatePetProfileSchema>;
export type OwnerInput = z.infer<typeof ownerSchema>;
export type TimeSlotInput = z.infer<typeof timeSlotSchema>;
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;
export type WalkInInput = z.infer<typeof walkInSchema>;
export type TreatmentInput = z.infer<typeof treatmentSchema>;
export type CreateMedicalRecordInput = z.infer<typeof createMedicalRecordSchema>;
export type LabResultInput = z.infer<typeof labResultSchema>;
export type VaccinationInput = z.infer<typeof vaccinationSchema>;
export type TreatmentTemplateInput = z.infer<typeof treatmentTemplateSchema>;
export type UploadInput = z.infer<typeof uploadSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
export type PaymentPlanInput = z.infer<typeof paymentPlanSchema>;
export type ServiceItemInput = z.infer<typeof serviceItemSchema>;
export type StaffInput = z.infer<typeof staffSchema>;
export type ShiftInput = z.infer<typeof shiftSchema>;
export type UnavailabilityInput = z.infer<typeof unavailabilitySchema>;
export type MessageInput = z.infer<typeof messageSchema>;
export type NotificationPreferenceInput = z.infer<typeof notificationPreferenceSchema>;
export type BrandingInput = z.infer<typeof brandingSchema>;
export type CreateTenantInput = z.infer<typeof createTenantSchema>;
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;
export type ClinicSettingsInput = z.infer<typeof clinicSettingsSchema>;
export type GroupSettingsInput = z.infer<typeof groupSettingsSchema>;
export type ReportRequestInput = z.infer<typeof reportRequestSchema>;
export type DateRangeInput = { from: string; to: string };
