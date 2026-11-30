import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Harness, createHarness, ids, people } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h?.close());

const ME = '{ me { id name role permissions clinic { id name } clinics { id } } }';
const PATIENTS = '{ patients { totalCount edges { node { id name } } } }';
const APPTS = `query ($c: ID!, $r: DateRangeInputType!) { appointments(clinicId: $c, dateRange: $r) { totalCount } }`;
const range = { from: '2020-01-01', to: '2020-12-31' };

describe('authentication', () => {
  it('rejects anonymous, forged and expired callers', async () => {
    expect((await h.gql(null, PATIENTS)).code).toBe('UNAUTHENTICATED');
    const bad = await h
      .http()
      .post('/graphql')
      .set('authorization', 'Bearer junk')
      .send({ query: PATIENTS });
    expect(bad.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
    const expired = await h.token(people.james, { expiresIn: '-1m' });
    const r = await h
      .http()
      .post('/graphql')
      .set('authorization', `Bearer ${expired}`)
      .send({ query: PATIENTS });
    expect(r.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('describes the signed-in person', async () => {
    const { data } = await h.gql(people.james, ME);
    expect(data.me).toMatchObject({
      id: ids.james,
      role: 'vet',
      clinic: { id: ids.bondi },
      clinics: [{ id: ids.bondi }],
    });
  });

  it('refuses a token whose role or clinic disagrees with the database', async () => {
    expect((await h.gql({ ...people.grace, role: 'clinic_admin', sid: 'x1' }, ME)).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await h.gql({ ...people.grace, tenant_id: ids.freo, sid: 'x2' }, ME)).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await h.gql({ ...people.grace, sub: 'dev|ghost', sid: 'x3' }, ME)).code).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('serves public clinic pages to anyone, without private fields', async () => {
    const r = await h.gql(
      null,
      '{ publicClinic(slug: "bondi-harbour") { name branding { primaryColour } openingHours } publicClinics { slug } }',
    );
    expect(r.data.publicClinic.name).toBe('Bondi Harbour Vets');
    expect(r.data.publicClinics).toHaveLength(2);
    expect((await h.gql(null, '{ publicClinic(slug: "nope") { name } }')).code).toBe('NOT_FOUND');
  });
});

describe('first sign-in', () => {
  it('creates a pet owner account on the spot', async () => {
    const newcomer = {
      sub: 'auth0|new',
      role: 'pet_owner' as const,
      tenant_id: ids.bondi,
      org_id: ids.org,
      email: 'new@x.io',
      name: 'Nina New',
    };
    expect((await h.gql(newcomer, '{ myProfile { fullName email } }')).data.myProfile).toEqual({
      fullName: 'Nina New',
      email: 'new@x.io',
    });
    expect((await h.gql(newcomer, '{ myPets { id } }')).data.myPets).toEqual([]);
  });

  it('links an invited staff member by email, once, and only with the invited role', async () => {
    const invite = await h.gql(
      people.sarah,
      `mutation { createStaff(input: { fullName: "Ivy Invite", email: "ivy@x.io", role: "nurse" }) { id email } }`,
    );
    expect(invite.data.createStaff.email).toBe('ivy@x.io');
    const ivy = {
      sub: 'auth0|ivy',
      role: 'nurse' as const,
      tenant_id: ids.bondi,
      org_id: ids.org,
      email: 'IVY@x.io',
    };
    expect((await h.gql({ ...ivy, role: 'clinic_admin', sub: 'auth0|evil' }, ME)).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await h.gql(ivy, ME)).data.me.id).toBe(invite.data.createStaff.id);
    expect((await h.gql({ ...ivy, sub: 'auth0|second' }, ME)).code).toBe('UNAUTHENTICATED');
  });
});

describe('role-based access', () => {
  const cases: [keyof typeof people, string, boolean][] = [
    ['david', PATIENTS, false],
    ['grace', PATIENTS, true],
    ['grace', `{ medicalHistory(patientId: "${ids.biscuit}") { totalCount } }`, false],
    ['noah', `{ medicalHistory(patientId: "${ids.biscuit}") { totalCount } }`, true],
    ['james', '{ invoices { totalCount } }', false],
    ['grace', '{ invoices { totalCount } }', true],
    ['james', '{ auditLogs { totalCount } }', false],
    ['sarah', '{ auditLogs { totalCount } }', true],
    ['sarah', '{ organisation { id } }', false],
    ['michelle', '{ organisation { id } }', true],
    ['michelle', '{ organisations { id } }', false],
    ['super', '{ organisations { id } }', true],
    ['sarah', '{ myPets { id } }', false],
    ['david', '{ staff { id } }', false],
  ];
  it.each(cases)('%s runs %s: %s', async (who, query, allowed) => {
    const r = await h.gql(people[who], query);
    expect(r.code).toBe(allowed ? undefined : 'FORBIDDEN');
  });

  it('honours a token narrowed by the IdP', async () => {
    const r = await h.gql(
      { ...people.grace, permissions: ['appointments:read'], sid: 'narrow' },
      PATIENTS,
    );
    expect(r.code).toBe('FORBIDDEN');
  });

  it('hides sensitive fields by role', async () => {
    const q = `{ patient(id: "${ids.biscuit}") { name allergies owner { phone } labResults { testName } attachments { id } } }`;
    expect((await h.gql(people.grace, q)).data.patient).toMatchObject({
      labResults: null,
      attachments: null,
      owner: { phone: '+61400555010' },
    });
    expect((await h.gql(people.james, q)).data.patient.labResults.length).toBeGreaterThan(0);
    const staff = await h.gql(people.grace, '{ staff { fullName email } }');
    expect(staff.data.staff.every((s: { email: null }) => s.email === null)).toBe(true);
  });

  it('every query and mutation denies an anonymous caller unless declared public', async () => {
    const { data } = await h.gql(
      null,
      '{ __schema { queryType { fields { name args { name type { kind } } } } mutationType { fields { name } } } }',
    );
    expect(data.__schema.queryType.fields.length).toBeGreaterThan(40);
    const simple = data.__schema.queryType.fields
      .filter((f: any) => f.args.every((a: any) => a.type.kind !== 'NON_NULL'))
      .map((f: any) => f.name);
    for (const name of simple) {
      for (const query of [`{ ${name} }`, `{ ${name} { __typename } }`]) {
        const r = await h.gql(null, query);
        if (r.code === 'VALIDATION_ERROR') continue;
        expect([name, r.code]).toEqual([
          name,
          name.startsWith('public') ? undefined : 'UNAUTHENTICATED',
        ]);
      }
    }
  });
});

describe('tenant scope', () => {
  it('never mixes clinics under concurrent requests', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        h.gql(
          i % 2 ? people.sarah : people.olivia,
          '{ patients(pagination: { first: 100 }) { edges { node { id } } } }',
        ),
      ),
    );
    results.forEach((r, i) => {
      const found = r.data.patients.edges.map((e: any) => e.node.id);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((id: string) => id.startsWith(i % 2 ? '51' : '52'))).toBe(true);
    });
  });

  it('reports another clinic’s record as not found', async () => {
    expect((await h.gql(people.james, `{ patient(id: "${ids.juniper}") { id } }`)).code).toBe(
      'NOT_FOUND',
    );
  });

  it('lets assigned staff switch clinics and refuses everyone else', async () => {
    const header = { 'x-vetos-clinic-id': ids.freo };
    const amara = await h.gql(people.amara, PATIENTS, {}, header);
    expect(amara.data.patients.edges.every((e: any) => e.node.id.startsWith('52'))).toBe(true);
    expect((await h.gql(people.james, PATIENTS, {}, header)).code).toBe('FORBIDDEN');
    expect((await h.gql(people.david, '{ myPets { id } }', {}, header)).code).toBe('FORBIDDEN');
  });

  it('asks group admins to choose a clinic, then scopes them to it', async () => {
    const no = await h.gql(people.michelle, PATIENTS);
    expect([no.code, no.errors![0]!.message]).toEqual(['FORBIDDEN', 'Choose a clinic first.']);
    const yes = await h.gql(people.michelle, PATIENTS, {}, { 'x-vetos-clinic-id': ids.freo });
    expect(yes.data.patients.totalCount).toBe(4);
    const wrong = await h.gql(
      people.michelle,
      APPTS,
      { c: ids.bondi, r: range },
      { 'x-vetos-clinic-id': ids.freo },
    );
    expect(wrong.code).toBe('FORBIDDEN');
    expect(
      (await h.gql(people.michelle, PATIENTS, {}, { 'x-vetos-clinic-id': ids.org })).code,
    ).toBe('FORBIDDEN');
  });

  it('cuts off a suspended clinic at once, and restores it', async () => {
    const suspend = (op: string) =>
      h.gql(people.michelle, `mutation { ${op}(id: "${ids.freo}") { status } }`);
    expect((await suspend('suspendClinic')).data.suspendClinic.status).toBe('suspended');
    expect((await h.gql(people.olivia, PATIENTS)).code).toBe('UNAUTHENTICATED');
    expect((await suspend('activateClinic')).data.activateClinic.status).toBe('active');
    expect((await h.gql(people.olivia, PATIENTS)).code).toBeUndefined();
  });
});

describe('sessions', () => {
  it('lists devices and signs the others out', async () => {
    await h.gql({ ...people.noah, sid: 'laptop' }, ME, {}, { 'user-agent': 'Laptop' });
    await h.gql({ ...people.noah, sid: 'phone' }, ME, {}, { 'user-agent': 'Phone' });
    const list = await h.gql(
      { ...people.noah, sid: 'laptop' },
      '{ mySessions { device current } }',
    );
    expect(list.data.mySessions.find((s: any) => s.device === 'Laptop').current).toBe(true);
    const out = await h.gql({ ...people.noah, sid: 'laptop' }, 'mutation { revokeOtherSessions }');
    expect(out.data.revokeOtherSessions).toBeGreaterThanOrEqual(1);
    expect((await h.gql({ ...people.noah, sid: 'phone' }, ME)).code).toBe('UNAUTHENTICATED');
    expect((await h.gql({ ...people.noah, sid: 'laptop' }, ME)).code).toBeUndefined();
  });

  it('enforces a single session when the clinic turns it on', async () => {
    const set = (v: boolean) =>
      h.gql(people.sarah, 'mutation ($v: JSON!) { updateClinicSettings(values: $v) { key } }', {
        v: { singleSession: v },
      });
    await set(true);
    await h.gql({ ...people.grace, sid: 'first' }, ME);
    await h.gql({ ...people.grace, sid: 'second' }, ME);
    expect((await h.gql({ ...people.grace, sid: 'first' }, ME)).code).toBe('UNAUTHENTICATED');
    await set(false);
  });
});

describe('settings and branding', () => {
  it('cascades group values, honours locks and resets overrides', async () => {
    const read = async () =>
      Object.fromEntries(
        (
          await h.gql(people.sarah, '{ clinicSettings { key value source locked } }')
        ).data.clinicSettings.map((s: any) => [s.key, s]),
      );
    expect((await read()).mandatoryDiagnosis).toMatchObject({
      value: true,
      source: 'group',
      locked: true,
    });
    const locked = await h.gql(
      people.sarah,
      'mutation ($v: JSON!) { updateClinicSettings(values: $v) { key } }',
      { v: { mandatoryDiagnosis: false } },
    );
    expect(locked.fields).toEqual(['mandatoryDiagnosis']);
    await h.gql(people.sarah, 'mutation ($v: JSON!) { updateClinicSettings(values: $v) { key } }', {
      v: { slotMinutes: 15 },
    });
    expect((await read()).slotMinutes).toMatchObject({ value: 15, source: 'clinic' });
    await h.gql(
      people.sarah,
      'mutation { updateClinicSettings(values: {}, reset: ["slotMinutes"]) { key } }',
    );
    expect((await read()).slotMinutes).toMatchObject({ value: 30, source: 'default' });
    const unknown = await h.gql(
      people.sarah,
      'mutation { updateClinicSettings(values: { rogue: 1 }) { key } }',
    );
    expect(unknown.code).toBe('VALIDATION_ERROR');
  });

  it('updates branding and audits it', async () => {
    const r = await h.gql(
      people.sarah,
      `mutation { updateClinic(input: { branding: { primaryColour: "#123456" }, phone: "0255 501 009" }) { branding { primaryColour } phone } }`,
    );
    expect(r.data.updateClinic).toEqual({
      branding: { primaryColour: '#123456' },
      phone: '+61255501009',
    });
    const log = await h.gql(
      people.sarah,
      '{ auditLogs(entityType: "clinic", pagination: { first: 1 }) { edges { node { actorName action diff } } } }',
    );
    const { node } = log.data.auditLogs.edges[0];
    expect(node.actorName).toBe('Sarah Lindqvist');
    expect(JSON.stringify(node.diff)).not.toContain('255501009');
  });

  it('manages groups and clinics', async () => {
    const save = await h.gql(
      people.michelle,
      'mutation { updateGroupSettings(input: { values: { invoiceDueDays: 21, mandatoryDiagnosis: true }, locked: ["mandatoryDiagnosis"] }) { settings } }',
    );
    expect(save.data.updateGroupSettings.settings.values.invoiceDueDays).toBe(21);
    const create = (slug: string) =>
      h.gql(
        people.michelle,
        `mutation { createClinic(input: { name: "Manly", slug: "${slug}", timezone: "Australia/Sydney" }) { id name } }`,
      );
    expect((await create('manly')).data.createClinic.name).toBe('Manly');
    expect((await create('manly')).fields).toEqual(['slug']);
    expect(
      (await h.gql(people.michelle, '{ organisationClinics { id } }')).data.organisationClinics,
    ).toHaveLength(3);
    const foreign = await h.gql(people.michelle, `{ organisation(orgId: "${ids.bondi}") { id } }`);
    expect(foreign.code).toBe('FORBIDDEN');
    const org = await h.gql(
      people.super,
      'mutation { createOrganisation(input: { name: "Second Group" }) { id clinicCount } }',
    );
    expect(org.data.createOrganisation.clinicCount).toBe(0);
    expect(
      (await h.gql(people.super, 'mutation { createOrganisation(input: { name: " " }) { id } }'))
        .fields,
    ).toEqual(['name']);
    expect(
      (
        await h.gql(
          people.super,
          'mutation { createOrganisation(input: { name: "x", subscriptionTier: "gold" }) { id } }',
        )
      ).fields,
    ).toEqual(['subscriptionTier']);
    expect((await h.gql(people.super, '{ organisation { id } }')).fields).toEqual(['orgId']);
  });
});

describe('request handling', () => {
  it('hides unexpected failures and logs them without personal data', async () => {
    const { PatientsRepository } = await import('../src/modules/patients/patients.repository');
    const spy = vi
      .spyOn(h.app.get(PatientsRepository, { strict: false }), 'find')
      .mockRejectedValueOnce(new Error('boom for david@vetos.local'));
    const r = await h.gql(people.sarah, `{ patient(id: "${ids.biscuit}") { id } }`);
    spy.mockRestore();
    expect([r.code, r.errors![0]!.message]).toEqual([
      'INTERNAL_ERROR',
      'Something went wrong on our side. Please try again.',
    ]);
    const line = h.logs.find((l) => l.includes('graphql.error'))!;
    expect(line).toContain('boom for [email]');
  });

  it('limits depth and size, and hides internals', async () => {
    const deep = `{ patients { edges { node { owner { patients { owner { patients { owner { patients { owner { patients { name } } } } } } } } } } } }`;
    expect((await h.gql(people.sarah, deep)).code).toBe('VALIDATION_ERROR');
    const wide = `{ ${Array.from({ length: 401 }, (_, i) => `a${i}: unreadNotificationCount`).join(' ')} }`;
    expect((await h.gql(people.sarah, wide)).errors![0]!.message).toContain('too large');
    expect((await h.gql(people.sarah, '{ nope }')).code).toBe('VALIDATION_ERROR');
    expect((await h.gql(people.sarah, '{ patient(id: "not-a-uuid") { id } }')).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('echoes a sane request id and replaces a hostile one', async () => {
    const send = async (id: string) =>
      (
        await h
          .http()
          .post('/graphql')
          .set('x-request-id', id)
          .send({ query: '{ publicClinics { id } }' })
      ).headers['x-request-id'];
    expect(await send('abc-123456')).toBe('abc-123456');
    expect(await send('bad id;')).not.toBe('bad id;');
  });

  it('logs with correlation and no personal data', async () => {
    h.logs.length = 0;
    await h.gql(people.sarah, 'query Find($s: String) { owners(search: $s) { totalCount } }', {
      s: 'david@vetos.local',
    });
    const line = h.logs.map((l) => JSON.parse(l)).find((l) => l.action === 'graphql.operation');
    expect(line).toMatchObject({ operation: 'Find', tenantId: ids.bondi, userId: ids.sarah });
    expect(h.logs.join('')).not.toContain('david@');
  });
});
