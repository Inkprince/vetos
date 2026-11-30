import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as v from './index';

const id = '7b0c9f0a-8f0e-4c39-9a5f-0a1b2c3d4e5f';
const errorsOf = (schema: z.ZodType, input: unknown) => {
  const r = schema.safeParse(input);
  return r.success ? [] : v.toFieldErrors(r.error);
};
const fieldsOf = (schema: z.ZodType, input: unknown) => errorsOf(schema, input).map((e) => e.field);

describe('common', () => {
  it('normalises Australian mobiles and rejects junk', () => {
    expect(v.phone.parse('0400 111 222')).toBe('+61400111222');
    expect(v.phone.parse('+44 20 7946 0958')).toBe('+442079460958');
    expect(v.phone.safeParse('12').success).toBe(false);
  });

  it('lowercases email', () => expect(v.email.parse(' Sarah@Clinic.AU ')).toBe('sarah@clinic.au'));

  it('bounds date ranges', () => {
    expect(fieldsOf(v.dateRangeSchema, { from: '2026-02-01', to: '2026-01-01' })).toEqual(['to']);
    expect(fieldsOf(v.dateRangeSchema, { from: '2024-01-01', to: '2026-01-01' })).toEqual(['to']);
    expect(fieldsOf(v.dateRangeSchema, { from: '2026-01-01', to: '2026-01-01' })).toEqual([]);
  });

  it('reports form-level errors under _form', () =>
    expect(errorsOf(v.ownerSchema, 'nope')[0]?.field).toBe('_form'));
});

describe('patients', () => {
  const base = { ownerId: id, name: ' Biscuit ', species: 'dog' };

  it('applies defaults and blanks become null', () => {
    expect(v.createPatientSchema.parse({ ...base, breed: '', dob: '' })).toMatchObject({
      name: 'Biscuit',
      breed: null,
      dob: null,
      allergies: [],
      sex: 'unknown',
    });
  });

  it.each([
    [{ name: '  ' }, 'name'],
    [{ species: 'dragon' }, 'species'],
    [{ microchip: '12' }, 'microchip'],
    [{ weightKg: -1 }, 'weightKg'],
    [{ dob: '2999-01-01' }, 'dob'],
    [{ ownerId: 'x' }, 'ownerId'],
  ])('rejects %j', (patch, field) =>
    expect(fieldsOf(v.createPatientSchema, { ...base, ...patch })).toContain(field),
  );

  it('an update touches only the fields it was given', () => {
    expect(v.updatePatientSchema.parse({ weightKg: 7 })).toEqual({ weightKg: 7 });
    expect(v.updatePetProfileSchema.parse({ name: 'Pip' })).toEqual({ name: 'Pip' });
    expect(v.updatePatientSchema.parse({})).toEqual({});
    expect(v.updateTenantSchema.parse({ name: 'X' })).toEqual({ name: 'X' });
    expect(v.clinicSettingsSchema.parse({ slotMinutes: 15 })).toEqual({ slotMinutes: 15 });
  });

  it('strips allergies from a pet owner profile edit', () =>
    expect(v.petProfileSchema.parse({ ...base, allergies: ['x'] })).not.toHaveProperty(
      'allergies',
    ));
});

describe('appointments', () => {
  const base = {
    patientId: id,
    vetId: id,
    type: 'consultation',
    startTime: '2026-11-30T09:00:00+11:00',
    endTime: '2026-11-30T09:30:00+11:00',
  };

  it('accepts a valid booking with recurrence', () =>
    expect(
      fieldsOf(v.createAppointmentSchema, {
        ...base,
        recurrence: { unit: 'week', interval: 2, count: 3 },
      }),
    ).toEqual([]));

  it('rejects reversed, oversized and over-recurring bookings', () => {
    expect(fieldsOf(v.createAppointmentSchema, { ...base, endTime: base.startTime })).toEqual([
      'endTime',
    ]);
    expect(
      fieldsOf(v.createAppointmentSchema, { ...base, endTime: '2026-11-30T23:00:00+11:00' }),
    ).toEqual(['endTime']);
    expect(
      fieldsOf(v.createAppointmentSchema, {
        ...base,
        recurrence: { unit: 'week', interval: 1, count: 99 },
      }),
    ).toEqual(['recurrence.count']);
    expect(
      fieldsOf(v.timeSlotSchema, { startTime: base.endTime, endTime: base.startTime }),
    ).toEqual(['endTime']);
  });

  it('requires a timezone on instants', () =>
    expect(
      fieldsOf(v.createAppointmentSchema, { ...base, startTime: '2026-11-30T09:00:00' }),
    ).toContain('startTime'));
});

describe('clinical', () => {
  it('requires a booster after the dose', () => {
    const base = { patientId: id, vaccine: 'C5', administeredOn: '2026-01-01' };
    expect(fieldsOf(v.vaccinationSchema, { ...base, dueOn: '2025-01-01' })).toEqual(['dueOn']);
    expect(v.vaccinationSchema.parse({ ...base, dueOn: '' }).dueOn).toBeNull();
  });

  it('limits uploads by type, size and name', () => {
    const base = {
      patientId: id,
      category: 'xray',
      fileName: 'a.pdf',
      fileType: 'application/pdf',
      sizeBytes: 10,
    };
    expect(fieldsOf(v.uploadSchema, base)).toEqual([]);
    expect(fieldsOf(v.uploadSchema, { ...base, fileType: 'text/html' })).toContain('fileType');
    expect(fieldsOf(v.uploadSchema, { ...base, sizeBytes: 26_000_000 })).toEqual(['sizeBytes']);
    expect(fieldsOf(v.uploadSchema, { ...base, fileName: '../etc/passwd' })).toEqual(['fileName']);
  });

  it('needs at least one treatment in a template', () =>
    expect(fieldsOf(v.treatmentTemplateSchema, { name: 'Dental', treatments: [] })).toEqual([
      'treatments',
    ]));
});

describe('billing', () => {
  it('rejects zero and fractional payments', () => {
    const base = { method: 'card', idempotencyKey: 'k' };
    expect(fieldsOf(v.paymentSchema, { ...base, amountCents: 0 })).toEqual(['amountCents']);
    expect(fieldsOf(v.paymentSchema, { ...base, amountCents: 1.5 })).toEqual(['amountCents']);
    expect(v.paymentSchema.parse({ ...base, amountCents: 1 }).kind).toBe('payment');
  });

  it('bounds payment plans', () =>
    expect(
      fieldsOf(v.paymentPlanSchema, {
        invoiceId: id,
        instalments: 1,
        firstDueDate: '2026-01-01',
        intervalWeeks: 9,
      }),
    ).toEqual(['instalments', 'intervalWeeks']));
});

describe('staff and settings', () => {
  it('rejects privileged roles from the staff form', () =>
    expect(
      fieldsOf(v.staffSchema, { fullName: 'A', email: 'a@b.co', role: 'super_admin' }),
    ).toEqual(['role']));

  it('orders shifts and leave', () => {
    expect(
      fieldsOf(v.shiftSchema, {
        userId: id,
        date: '2026-01-01',
        startTime: '17:00',
        endTime: '09:00',
      }),
    ).toEqual(['endTime']);
    expect(fieldsOf(v.unavailabilitySchema, { from: '2026-01-02', to: '2026-01-01' })).toEqual([
      'to',
    ]);
  });

  it('validates tenants and branding', () => {
    expect(
      fieldsOf(v.createTenantSchema, { name: 'X', slug: 'Bad Slug', timezone: 'Mars/Base' }),
    ).toEqual(['slug', 'timezone']);
    expect(
      fieldsOf(v.brandingSchema, { primaryColour: 'red', logoUrl: 'javascript:alert(1)' }),
    ).toEqual(['primaryColour', 'logoUrl']);
  });

  it('rejects unknown settings and bad hours', () => {
    expect(v.clinicSettingsSchema.safeParse({ rogue: 1 }).success).toBe(false);
    const hours = Array(7).fill(null);
    hours[1] = { open: '18:00', close: '08:00' };
    expect(fieldsOf(v.clinicSettingsSchema, { openingHours: hours })).toEqual([
      'openingHours.1.close',
    ]);
    expect(v.groupSettingsSchema.parse({})).toEqual({ values: {}, locked: [] });
  });
});
