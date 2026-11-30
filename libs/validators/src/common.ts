import { z } from 'zod';

export const uuid = z.uuid('Choose a valid option.');
export const isoDate = z.iso.date('Enter a valid date.');
export const isoDateTime = z.iso.datetime({ offset: true, error: 'Enter a valid date and time.' });
export const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time as HH:MM.');

export const requiredText = (label: string, max = 200) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);

/** Optional text: blank form inputs become null rather than an empty string in the database. */
export const optionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .nullish()
    .transform((v) => (v ? v : null));

export const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));

/** E.164, or an Australian local number that is normalised to it. */
export const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .transform((v) => (/^0\d{9}$/.test(v) ? `+61${v.slice(1)}` : v))
  .refine((v) => /^\+[1-9]\d{7,14}$/.test(v), 'Enter a phone number, for example 0400 000 000.');

export const cents = z
  .number('Enter an amount.')
  .int('Enter a whole number of cents.')
  .min(0, 'Amount cannot be negative.')
  .max(100_000_000, 'Amount is too large.');

export const positiveCents = cents.min(1, 'Amount must be more than zero.');

export const dateRangeSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, {
    path: ['to'],
    message: 'End date must be on or after the start date.',
  })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 366 * 86_400_000, {
    path: ['to'],
    message: 'Choose a range of one year or less.',
  });

export interface ValidationIssue {
  field: string;
  message: string;
}

export const toFieldErrors = (error: z.ZodError): ValidationIssue[] =>
  error.issues.map((i) => ({
    field: i.path.length ? i.path.join('.') : '_form',
    message: i.message,
  }));
