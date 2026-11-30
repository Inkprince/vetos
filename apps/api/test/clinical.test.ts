import { writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, createHarness, ids, people } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h?.close());
beforeEach(() => {
  h.clock.now = null;
});

const CREATE = `mutation ($i: CreateAppointmentInput!) { createAppointment(input: $i) { id status seriesId startTime } }`;
const at = (iso: string, minutes = 30) => ({
  startTime: iso,
  endTime: new Date(Date.parse(iso) + minutes * 60_000).toISOString(),
});
let day = 1;
/** A free slot far from the seed data. */
const freeSlot = () => at(`2032-03-${String(day++).padStart(2, '0')}T00:00:00Z`);
const book = async (over: object = {}) =>
  h.gql(people.grace, CREATE, {
    i: { patientId: ids.biscuit, vetId: ids.james, type: 'consultation', ...freeSlot(), ...over },
  });
const setStatus = (id: string, status: string, who = people.james) =>
  h.gql(who, `mutation { updateAppointmentStatus(id: "${id}", status: ${status}) { status } }`);
const complete = async (id: string) => {
  for (const s of ['checked_in', 'in_progress', 'completed'])
    expect((await setStatus(id, s)).code).toBeUndefined();
};

describe('patients', () => {
  const owner = {
    fullName: 'Kim Vale',
    email: 'kim@x.io',
    phone: '0400 111 222',
    address: '1 Road',
  };

  it('registers an owner and a patient, encrypting contact details', async () => {
    const o = await h.gql(
      people.grace,
      'mutation ($i: OwnerInput!) { createOwner(input: $i) { id phone patients { id } } }',
      { i: owner },
    );
    expect(o.data.createOwner).toMatchObject({ phone: '+61400111222', patients: [] });
    const p = await h.gql(
      people.grace,
      'mutation ($i: CreatePatientInput!) { createPatient(input: $i) { id name species owner { fullName } } }',
      {
        i: {
          ownerId: o.data.createOwner.id,
          name: 'Pip',
          species: 'cat',
          microchip: '956000099990001',
        },
      },
    );
    expect(p.data.createPatient).toMatchObject({ name: 'Pip', owner: { fullName: 'Kim Vale' } });
    const [row] = await h.bondi<{ phone_enc: string; email_enc: string }>(
      'SELECT o.phone_enc, u.email_enc FROM owners o JOIN users u ON u.id = o.user_id WHERE o.id = $1',
      [o.data.createOwner.id],
    );
    expect(row!.phone_enc).toMatch(/^v1:/);
    expect(row!.email_enc).not.toContain('kim');
    expect(h.queue.named('crm.syncOwner')).toHaveLength(1);

    const dup = await h.gql(
      people.grace,
      'mutation ($i: OwnerInput!) { createOwner(input: $i) { id } }',
      { i: { ...owner, email: 'KIM@x.io' } },
    );
    expect(dup.fields).toEqual(['email']);
    const found = await h.gql(people.grace, '{ owners(search: "kim@x.io") { totalCount } }');
    expect(found.data.owners.totalCount).toBe(1);
    const changed = await h.gql(
      people.grace,
      'mutation ($id: ID!, $i: OwnerInput!) { updateOwner(id: $id, input: $i) { fullName address } }',
      { id: o.data.createOwner.id, i: { ...owner, fullName: 'Kim V', address: '' } },
    );
    expect(changed.data.updateOwner).toEqual({ fullName: 'Kim V', address: null });
    expect(
      (await h.gql(people.grace, `{ owner(id: "${o.data.createOwner.id}") { email } }`)).data.owner
        .email,
    ).toBe('kim@x.io');
  });

  it('validates input with the same messages as the form', async () => {
    const r = await h.gql(
      people.grace,
      'mutation ($i: CreatePatientInput!) { createPatient(input: $i) { id } }',
      {
        i: { ownerId: ids.davidOwner, name: '', species: 'dog', microchip: '12' },
      },
    );
    expect(r.errors![0]!.extensions.validationErrors).toEqual([
      { field: 'name', message: 'Name is required.' },
      { field: 'microchip', message: 'A microchip number has 9 to 15 digits.' },
    ]);
  });

  it('refuses duplicate microchips and another clinic’s owner', async () => {
    const make = (i: object) =>
      h.gql(
        people.grace,
        'mutation ($i: CreatePatientInput!) { createPatient(input: $i) { id } }',
        { i: { ownerId: ids.davidOwner, name: 'X', species: 'dog', ...i } },
      );
    expect((await make({ microchip: '956000012340001' })).fields).toEqual(['microchip']);
    expect((await make({ ownerId: ids.zoeOwner })).code).toBe('NOT_FOUND');
  });

  it('searches by pet, owner and microchip, escaping wildcards', async () => {
    const search = async (s: string) =>
      (
        await h.gql(
          people.grace,
          'query ($s: String) { patients(search: $s) { edges { node { name } } } }',
          { s },
        )
      ).data.patients.edges.map((e: any) => e.node.name);
    expect(await search('bisc')).toEqual(['Biscuit']);
    expect(await search('David Marsh')).toEqual(['Biscuit', 'Waffles']);
    expect(await search('956000012340003')).toEqual(['Miso']);
    expect(await search('%')).toEqual([]);
  });

  it('pages forward and back with stable cursors', async () => {
    const page = (p: object) =>
      h.gql(
        people.grace,
        'query ($p: PaginationInput) { patients(pagination: $p) { totalCount edges { cursor node { name } } pageInfo { hasNextPage hasPreviousPage startCursor endCursor } } }',
        { p },
      );
    const all = (await page({ first: 100 })).data.patients;
    const one = (await page({ first: 2 })).data.patients;
    const two = (await page({ first: 2, after: one.pageInfo.endCursor })).data.patients;
    expect([...one.edges, ...two.edges].map((e: any) => e.node.name)).toEqual(
      all.edges.slice(0, 4).map((e: any) => e.node.name),
    );
    const back = (await page({ last: 2, before: two.pageInfo.startCursor })).data.patients;
    expect(back.edges).toEqual(one.edges);
    expect((await page({ first: 2, after: 'forged' })).fields).toEqual(['cursor']);
    expect((await page({ first: 500 })).fields).toEqual(['first']);
  });

  it('updates, audits what changed and soft deletes', async () => {
    const r = await h.gql(
      people.noah,
      `mutation { updatePatient(id: "${ids.waffles}", input: { weightKg: 7.4, allergies: ["Latex"] }) { weightKg allergies } }`,
    );
    expect(r.data.updatePatient).toEqual({ weightKg: 7.4, allergies: ['Latex'] });
    const log = await h.gql(
      people.sarah,
      `{ auditLogs(entityId: "${ids.waffles}", search: "Noah") { edges { node { action diff } } } }`,
    );
    expect(log.data.auditLogs.edges[0].node).toEqual({
      action: 'update',
      diff: { weightKg: { from: 7.1, to: 7.4 }, allergies: { from: [], to: ['Latex'] } },
    });

    expect(
      (
        await h.gql(
          people.noah,
          `mutation { updatePatient(id: "${ids.waffles}", input: {}) { name } }`,
        )
      ).data.updatePatient.name,
    ).toBe('Waffles');

    const o = await h.gql(
      people.grace,
      'mutation ($i: CreatePatientInput!) { createPatient(input: $i) { id } }',
      { i: { ownerId: ids.davidOwner, name: 'Temp', species: 'dog' } },
    );
    const { id } = o.data.createPatient;
    expect(
      (await h.gql(people.sarah, `mutation { deletePatient(id: "${id}") }`)).data.deletePatient,
    ).toBe(true);
    expect((await h.gql(people.sarah, `{ patient(id: "${id}") { id } }`)).code).toBe('NOT_FOUND');
    expect(await h.bondi('SELECT 1 FROM patients WHERE id = $1', [id])).toHaveLength(1);
    await book();
    expect(
      (await h.gql(people.sarah, `mutation { deletePatient(id: "${ids.biscuit}") }`)).code,
    ).toBe('VALIDATION_ERROR');
  });
});

describe('appointments', () => {
  it('books, tells the owner and vet, and detects conflicts', async () => {
    h.queue.jobs.length = 0;
    const slot = freeSlot();
    const first = await book(slot);
    expect(first.data.createAppointment.status).toBe('scheduled');
    const notes = await h.bondi<{ user_id: string }>(
      `SELECT user_id FROM notifications WHERE dedupe_key LIKE $1`,
      [`appointment_booked:${first.data.createAppointment.id}%`],
    );
    expect(new Set(notes.map((n) => n.user_id))).toEqual(new Set([ids.david, ids.james]));
    const clash = await book({ ...slot, patientId: ids.miso });
    expect(clash.errors![0]!.extensions.validationErrors).toEqual([
      { field: 'startTime', message: 'This vet already has an appointment at that time.' },
    ]);
    expect((await book({ ...slot, vetId: ids.amara })).code).toBeUndefined();
    expect((await book({ vetId: ids.grace })).fields).toEqual(['vetId']);
    expect((await book({ vetId: ids.raj })).fields).toEqual(['vetId']);
  });

  it('lets exactly one of many simultaneous bookings through', async () => {
    const slot = freeSlot();
    const results = await Promise.all(Array.from({ length: 6 }, () => book(slot)));
    expect(results.filter((r) => !r.code)).toHaveLength(1);
  });

  it('creates a recurring series at the same local time across daylight saving', async () => {
    const r = await book({
      ...at('2032-09-20T23:00:00Z'),
      recurrence: { unit: 'week', interval: 2, count: 3 },
    });
    const rows = await h.bondi<{ t: string }>(
      `SELECT to_char(start_time AT TIME ZONE 'Australia/Sydney', 'YYYY-MM-DD HH24:MI') AS t FROM appointments WHERE series_id = $1 ORDER BY start_time`,
      [r.data.createAppointment.seriesId],
    );
    expect(rows.map((x) => x.t)).toEqual([
      '2032-09-21 09:00',
      '2032-10-05 09:00',
      '2032-10-19 09:00',
    ]);
  });

  it('books none of a series when one visit clashes', async () => {
    await book(at('2032-05-15T00:00:00Z'));
    const before = await h.bondi<{ n: number }>('SELECT count(*) AS n FROM appointments');
    const r = await book({
      ...at('2032-05-01T00:00:00Z'),
      recurrence: { unit: 'week', interval: 1, count: 4 },
    });
    expect(r.errors![0]!.message).toContain('2032-05-15');
    expect(await h.bondi('SELECT count(*) AS n FROM appointments')).toEqual(before);
  });

  it('reschedules, including to another vet, and refuses conflicts and finished visits', async () => {
    const a = (await book()).data.createAppointment.id;
    const taken = freeSlot();
    await book(taken);
    const move = (id: string, s: object) =>
      h.gql(
        people.grace,
        'mutation ($id: ID!, $s: TimeSlotInput!) { rescheduleAppointment(id: $id, newSlot: $s) { vet { id } startTime } }',
        { id, s },
      );
    expect((await move(a, taken)).fields).toEqual(['startTime']);
    expect((await move(a, { ...taken, vetId: ids.amara })).data.rescheduleAppointment.vet.id).toBe(
      ids.amara,
    );
    expect((await move(a, { ...freeSlot(), vetId: ids.grace })).fields).toEqual(['vetId']);
    await complete(a);
    expect((await move(a, freeSlot())).code).toBe('VALIDATION_ERROR');
  });

  it('enforces the visit lifecycle', async () => {
    const a = (await book()).data.createAppointment.id;
    expect((await setStatus(a, 'completed')).errors![0]!.message).toBe(
      'An appointment cannot go from scheduled to completed.',
    );
    expect((await setStatus(a, 'cancelled')).code).toBe('VALIDATION_ERROR');
    h.queue.jobs.length = 0;
    await complete(a);
    expect(h.queue.named('invoice.generate')).toEqual([
      {
        name: 'invoice.generate',
        payload: { tenantId: ids.bondi, appointmentId: a },
        jobId: `invoice-${a}`,
      },
    ]);
    expect(
      (await h.gql(people.grace, `mutation { cancelAppointment(id: "${a}") { id } }`)).code,
    ).toBe('VALIDATION_ERROR');
  });

  it('cancels, frees the slot and records why', async () => {
    const slot = freeSlot();
    const a = (await book(slot)).data.createAppointment.id;
    const r = await h.gql(
      people.grace,
      `mutation { cancelAppointment(id: "${a}", reason: "Owner away") { status cancelReason } }`,
    );
    expect(r.data.cancelAppointment).toEqual({ status: 'cancelled', cancelReason: 'Owner away' });
    expect((await book(slot)).code).toBeUndefined();
  });

  it('lists by clinic day with filters', async () => {
    const list = (args: string) =>
      h.gql(
        people.grace,
        `{ appointments(clinicId: "${ids.bondi}", dateRange: { from: "2032-03-01", to: "2032-03-31" } ${args}) { totalCount edges { node { status vet { id } } } } }`,
      );
    expect((await list('')).data.appointments.totalCount).toBeGreaterThan(3);
    const cancelled = (await list('status: cancelled')).data.appointments.edges;
    expect(cancelled.every((e: any) => e.node.status === 'cancelled')).toBe(true);
    const amara = (await list(`vetId: "${ids.amara}"`)).data.appointments.edges;
    expect(amara.every((e: any) => e.node.vet.id === ids.amara)).toBe(true);
    const one = await h.gql(
      people.grace,
      `{ appointment(id: "${(await book()).data.createAppointment.id}") { reason patient { name } } }`,
    );
    expect(one.data.appointment.patient.name).toBe('Biscuit');
  });

  it('offers only open, rostered, free and timely slots', async () => {
    const slots = async (date: string, type = 'consultation', vet = '') =>
      (
        await h.gql(
          people.grace,
          `{ availableSlots(date: "${date}", type: ${type} ${vet}) { vetId startTime } }`,
        )
      ).data.availableSlots;
    // Monday 5 April 2032 in Sydney (UTC+10 after daylight saving ends on the 4th).
    h.clock.now = new Date('2032-04-01T00:00:00Z');
    expect(await slots('2032-04-05')).toEqual([]);
    const shift = (userId: string) =>
      h.gql(people.sarah, 'mutation ($i: ShiftInput!) { createShift(input: $i) { id } }', {
        i: { userId, date: '2032-04-05', startTime: '08:00', endTime: '10:00' },
      });
    expect((await shift(ids.james)).code).toBeUndefined();
    const open = await slots('2032-04-05');
    expect(open.map((s: any) => s.startTime)).toEqual([
      '2032-04-04T22:00:00.000Z',
      '2032-04-04T22:30:00.000Z',
      '2032-04-04T23:00:00.000Z',
      '2032-04-04T23:30:00.000Z',
    ]);
    await book(at('2032-04-04T22:30:00Z'));
    expect(await slots('2032-04-05')).toHaveLength(3);
    expect(await slots('2032-04-05', 'dental')).toHaveLength(1);
    expect(await slots('2032-04-05', 'consultation', `vetId: "${ids.amara}"`)).toEqual([]);
    h.clock.now = new Date('2032-04-04T21:15:00Z');
    expect(await slots('2032-04-05')).toHaveLength(1);
    expect(await slots('2032-04-04')).toEqual([]);
    expect(await slots('2032-01-01')).toEqual([]);
    expect(await slots('2033-01-01')).toEqual([]);
    await h.gql(
      people.james,
      'mutation { addUnavailability(input: { from: "2032-04-05", to: "2032-04-05" }) { id } }',
    );
    expect(await slots('2032-04-05')).toEqual([]);
  });

  it('runs the walk-in queue by urgency', async () => {
    const add = (priority: string) =>
      h.gql(people.grace, 'mutation ($i: WalkInInput!) { addWalkIn(input: $i) { id position } }', {
        i: { patientId: ids.miso, reason: 'Fit', priority },
      });
    const emergency = (await add('emergency')).data.addWalkIn;
    expect(emergency.position).toBe(1);
    const queue = (await h.gql(people.grace, '{ walkIns { id priority patient { name } } }')).data
      .walkIns;
    expect(queue.map((w: any) => w.priority)).toEqual(['emergency', 'urgent', 'routine']);
    h.clock.now = new Date('2032-06-01T02:00:00Z');
    const start = (id: string, vet: string) =>
      h.gql(
        people.grace,
        `mutation { startWalkIn(id: "${id}", vetId: "${vet}") { status type source patient { name } } }`,
      );
    expect((await start(emergency.id, ids.james)).data.startWalkIn).toEqual({
      status: 'checked_in',
      type: 'emergency',
      source: 'walk_in',
      patient: { name: 'Miso' },
    });
    expect((await start(emergency.id, ids.james)).code).toBe('NOT_FOUND');
    expect((await start(queue[1].id, ids.james)).fields).toEqual(['vetId']);
    expect(
      (await h.gql(people.grace, `mutation { removeWalkIn(id: "${queue[1].id}") }`)).data
        .removeWalkIn,
    ).toBe(true);
  });
});

describe('N+1 protection', () => {
  it('uses a constant number of queries however many appointments are listed', async () => {
    const q = (
      n: number,
    ) => `{ appointments(clinicId: "${ids.bondi}", dateRange: { from: "2026-01-01", to: "2026-12-31" }, pagination: { first: ${n} }) {
      edges { node { id patient { name owner { fullName } vaccinations { vaccine } } vet { fullName } medicalRecord { id treatments { name } } invoice { items { description } payments { id } } } } } }`;
    const small = await h.countQueries(() => h.gql(people.sarah, q(2)));
    const large = await h.countQueries(() => h.gql(people.sarah, q(50)));
    expect(large.result.data.appointments.edges).toHaveLength(50);
    expect(large.queries.length).toBe(small.queries.length);
    const tally = new Map<string, number>();
    for (const sql of large.queries) tally.set(sql, (tally.get(sql) ?? 0) + 1);
    const repeated = [...tally].filter(([sql, n]) => n > 1 && /ANY\(\$1::uuid\[\]\)/.test(sql));
    expect(repeated).toEqual([]);
  });

  it('answers a typical list well inside the 200 ms budget', async () => {
    const times: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const started = performance.now();
      await h.gql(
        people.sarah,
        '{ patients(pagination: { first: 25 }) { edges { node { name owner { fullName } } } } }',
      );
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    expect(times[18]!).toBeLessThan(200);
  });
});

describe('medical records', () => {
  const input = (over: object = {}) => ({
    patientId: ids.biscuit,
    notes: 'Private clinical note',
    diagnosis: 'Healthy',
    visitSummary: 'All good',
    weightKg: 19.9,
    treatments: [
      { name: 'C5', costCents: 11500 },
      { name: 'Exam', costCents: 9500, quantity: 2 },
    ],
    ...over,
  });
  const create = (i: object, who = people.james) =>
    h.gql(
      who,
      'mutation ($i: CreateMedicalRecordInput!) { createMedicalRecord(input: $i) { id notes vet { fullName } treatments { name costCents } attachments { id } } }',
      { i },
    );

  it('saves an encrypted record, treatments and weight', async () => {
    const appointmentId = (await book()).data.createAppointment.id;
    const r = await create(input({ appointmentId }));
    expect(r.data.createMedicalRecord).toMatchObject({
      notes: 'Private clinical note',
      vet: { fullName: 'Dr James Whitlock' },
      attachments: [],
    });
    expect(r.data.createMedicalRecord.treatments).toHaveLength(2);
    const [row] = await h.bondi<{ notes_enc: string }>(
      'SELECT notes_enc FROM medical_records WHERE id = $1',
      [r.data.createMedicalRecord.id],
    );
    expect(row!.notes_enc).not.toContain('Private');
    expect(
      (await h.gql(people.james, `{ patient(id: "${ids.biscuit}") { weightKg } }`)).data.patient
        .weightKg,
    ).toBe(19.9);
    expect((await create(input({ appointmentId }))).fields).toEqual(['appointmentId']);
  });

  it('enforces group policy, the right patient and a real visit', async () => {
    expect((await create(input({ diagnosis: '' }))).fields).toEqual(['diagnosis']);
    expect((await create(input({ diagnosis: '', kind: 'note' }))).code).toBeUndefined();
    const appointmentId = (await book({ patientId: ids.miso })).data.createAppointment.id;
    expect((await create(input({ appointmentId }))).fields).toEqual(['appointmentId']);
    await h.gql(people.grace, `mutation { cancelAppointment(id: "${appointmentId}") { id } }`);
    expect((await create(input({ appointmentId, patientId: ids.miso }))).fields).toEqual([
      'appointmentId',
    ]);
    expect((await create(input(), people.noah)).code).toBe('FORBIDDEN');
    expect((await create(input({ patientId: ids.juniper }))).code).toBe('NOT_FOUND');
  });

  it('requires a recent consent form before surgery when the clinic says so', async () => {
    await h.gql(
      people.sarah,
      'mutation { updateClinicSettings(values: { mandatoryConsentForm: true }) { key } }',
    );
    expect((await create(input({ kind: 'surgery' }))).fields).toEqual(['kind']);
    await h.bondi(
      `INSERT INTO attachments (tenant_id, patient_id, category, file_name, file_url, file_type, size_bytes, status, uploaded_by)
       VALUES ($1, $2, 'consent', 'c.pdf', 'k', 'application/pdf', 1, 'ready', $3)`,
      [ids.bondi, ids.biscuit, ids.james],
    );
    expect((await create(input({ kind: 'surgery' }))).code).toBeUndefined();
    await h.gql(
      people.sarah,
      'mutation { updateClinicSettings(values: {}, reset: ["mandatoryConsentForm"]) { key } }',
    );
  });

  it('shows history and a merged timeline, and audits the read', async () => {
    const hist = await h.gql(
      people.noah,
      `{ medicalHistory(patientId: "${ids.biscuit}", pagination: { first: 3 }) { totalCount edges { node { diagnosis } } } }`,
    );
    expect(hist.data.medicalHistory.edges).toHaveLength(3);
    const tl = await h.gql(
      people.noah,
      `{ patientTimeline(patientId: "${ids.biscuit}") { kind title occurredOn } }`,
    );
    const kinds = new Set(tl.data.patientTimeline.map((e: any) => e.kind));
    expect([...kinds]).toEqual(
      expect.arrayContaining(['visit', 'treatment', 'vaccination', 'lab_result']),
    );
    const log = await h.gql(
      people.sarah,
      '{ auditLogs(entityType: "medical_history", search: "Noah") { totalCount } }',
    );
    expect(log.data.auditLogs.totalCount).toBe(1);
  });

  it('adds treatments until the visit is billed', async () => {
    const appointmentId = (await book()).data.createAppointment.id;
    const recordId = (await create(input({ appointmentId }))).data.createMedicalRecord.id;
    const add = () =>
      h.gql(
        people.james,
        `mutation { addTreatment(recordId: "${recordId}", input: { name: "Nail trim", costCents: 2500 }) { name } }`,
      );
    expect((await add()).data.addTreatment.name).toBe('Nail trim');
    await complete(appointmentId);
    await h.gql(
      people.grace,
      `mutation { generateInvoice(appointmentId: "${appointmentId}") { id } }`,
    );
    expect((await add()).code).toBe('VALIDATION_ERROR');
  });

  it('records lab results and vaccinations, and tracks what is due', async () => {
    const lab = await h.gql(
      people.noah,
      `mutation { addLabResult(input: { patientId: "${ids.miso}", testName: "T4", resultValue: "62", unit: "nmol/L", flag: "high", collectedOn: "2026-11-01" }) { flag } }`,
    );
    expect(lab.data.addLabResult.flag).toBe('high');
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const vax = (given: string, due: string) =>
      h.gql(
        people.noah,
        `mutation { addVaccination(input: { patientId: "${ids.miso}", vaccine: "FeLV", administeredOn: "${given}", dueOn: "${due}" }) { superseded } }`,
      );
    await vax('2025-11-01', soon);
    const due = async () =>
      (
        await h.gql(
          people.grace,
          '{ vaccinationsDue(withinDays: 30) { vaccine patient { name } } }',
        )
      ).data.vaccinationsDue.filter((v: any) => v.vaccine === 'FeLV');
    expect(await due()).toEqual([{ vaccine: 'FeLV', patient: { name: 'Miso' } }]);
    await vax('2026-11-20', '2027-11-20');
    expect(await due()).toEqual([]);
    const list = await h.gql(
      people.noah,
      `{ patient(id: "${ids.miso}") { vaccinations { vaccine superseded } } }`,
    );
    expect(
      list.data.patient.vaccinations
        .filter((v: any) => v.vaccine === 'FeLV')
        .map((v: any) => v.superseded),
    ).toEqual([false, true]);
  });

  it('manages templates, protecting the group’s', async () => {
    const save = (id: string | null, name: string) =>
      h.gql(
        people.james,
        'mutation ($id: ID, $i: TreatmentTemplateInput!) { saveTreatmentTemplate(id: $id, input: $i) { id name tenantId } }',
        { id, i: { name, treatments: [{ name: 'A', costCents: 1 }] } },
      );
    const mine = (await save(null, 'Mine')).data.saveTreatmentTemplate;
    expect(mine.tenantId).toBe(ids.bondi);
    expect((await save(mine.id, 'Renamed')).data.saveTreatmentTemplate.name).toBe('Renamed');
    const all = (await h.gql(people.noah, '{ treatmentTemplates { id tenantId treatments } }')).data
      .treatmentTemplates;
    const group = all.find((t: any) => t.tenantId === null);
    expect((await save(group.id, 'Hijack')).code).toBe('NOT_FOUND');
    const del = (id: string) =>
      h.gql(people.james, `mutation { deleteTreatmentTemplate(id: "${id}") }`);
    expect((await del(mine.id)).data.deleteTreatmentTemplate).toBe(true);
    expect((await del(group.id)).code).toBe('NOT_FOUND');
    const other = (await h.gql(people.raj, '{ treatmentTemplates { name } }')).data
      .treatmentTemplates;
    expect(other.map((t: any) => t.name)).not.toContain('Grass seed removal');
  });
});

describe('attachments', () => {
  const request = (i: object = {}) =>
    h.gql(
      people.noah,
      'mutation ($i: UploadInput!) { requestUpload(input: $i) { uploadUrl attachment { id status downloadUrl } } }',
      {
        i: {
          patientId: ids.biscuit,
          category: 'xray',
          fileName: 'chest.pdf',
          fileType: 'application/pdf',
          sizeBytes: 20,
          ...i,
        },
      },
    );
  const path = (url: string) => url.replace('http://api.test', '');
  const finish = (id: string) =>
    h.gql(people.noah, `mutation { completeUpload(id: "${id}") { status } }`);

  it('uploads to quarantine, queues the scan, and signs a download once clean', async () => {
    const { uploadUrl, attachment } = (await request()).data.requestUpload;
    expect(attachment).toMatchObject({ status: 'pending', downloadUrl: null });
    expect((await finish(attachment.id)).code).toBe('VALIDATION_ERROR');
    expect(
      (
        await h
          .http()
          .put(path(uploadUrl))
          .set('content-type', 'application/pdf')
          .send(Buffer.from('%PDF-1.7 x'))
      ).status,
    ).toBe(201);
    expect((await finish(attachment.id)).data.completeUpload.status).toBe('scanning');
    expect((await finish(attachment.id)).data.completeUpload.status).toBe('scanning');
    expect(h.queue.named('attachment.process')).toHaveLength(1);

    const { STORAGE } = await import('../src/common/tokens');
    const [row] = await h.bondi<{ file_url: string }>(
      'SELECT file_url FROM attachments WHERE id = $1',
      [attachment.id],
    );
    await (h.app.get(STORAGE) as any).promote(row!.file_url);
    await h.bondi(`UPDATE attachments SET status = 'ready' WHERE id = $1`, [attachment.id]);
    const list = await h.gql(
      people.james,
      `{ patient(id: "${ids.biscuit}") { attachments { id downloadUrl } } }`,
    );
    const url = list.data.patient.attachments.find((a: any) => a.id === attachment.id).downloadUrl;
    const got = await h.http().get(path(url));
    expect(got.status).toBe(200);
    expect(got.headers['content-disposition']).toContain('attachment; filename="chest.pdf"');

    expect((await h.http().get(path(url).replace('chest.pdf', 'other.pdf'))).status).toBe(403);
    expect(
      (await h.http().get(path(url).replace(/expires=\d+/, 'expires=99999999999999'))).status,
    ).toBe(403);
    expect((await h.http().put(path(url))).status).toBe(403);
    expect((await h.http().get('/files')).status).toBe(403);
    expect(
      (await h.gql(people.noah, `mutation { deleteAttachment(id: "${attachment.id}") }`)).data
        .deleteAttachment,
    ).toBe(true);
    expect((await finish(attachment.id)).code).toBe('NOT_FOUND');
  });

  it('rejects disallowed files before issuing a URL', async () => {
    expect((await request({ fileType: 'text/html' })).fields).toEqual(['fileType']);
    expect((await request({ sizeBytes: 30_000_000 })).fields).toEqual(['sizeBytes']);
    expect((await request({ patientId: ids.juniper })).code).toBe('NOT_FOUND');
  });

  it('keeps storage inside its root', async () => {
    const { LocalStorageAdapter } = await import('../src/adapters/storage');
    const s = new LocalStorageAdapter(h.config.STORAGE_LOCAL_DIR, 'http://x', 'secret');
    expect(() => s.read('clean', '../../etc/passwd')).toThrow('Invalid storage key');
    await s.write('a/b', Buffer.from('1'));
    expect((await s.read('clean', 'a/b')).toString()).toBe('1');
    await s.putQuarantined('q', Buffer.from('2'));
    await s.discard('q');
    expect(await s.exists('quarantine', 'q')).toBe(false);
    await writeFile(`${h.config.STORAGE_LOCAL_DIR}/outside`, 'x');
    await expect(s.exists('clean', '../outside')).rejects.toThrow('Invalid storage key');
  });
});
