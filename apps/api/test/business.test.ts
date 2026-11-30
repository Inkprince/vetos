import { hmacSign } from '@vetos/utils/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASE, IDENTITY } from '../src/common/tokens';
import { BillingService } from '../src/modules/billing/billing.service';
import { ReportingService } from '../src/modules/reporting/reporting.module';
import { type Harness, createHarness, ids, people } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h?.close());
beforeEach(() => {
  h.clock.now = null;
});

let day = 1;
const visit = async (
  o: { treatments?: object[]; patientId?: string; type?: string } = {},
): Promise<string> => {
  const start = `2033-03-${String(day++).padStart(2, '0')}T00:00:00Z`;
  const patientId = o.patientId ?? ids.biscuit;
  const a = await h.gql(
    people.grace,
    'mutation ($i: CreateAppointmentInputType!) { createAppointment(input: $i) { id } }',
    {
      i: {
        patientId,
        vetId: ids.james,
        type: o.type ?? 'consultation',
        startTime: start,
        endTime: start.replace('00:00:00', '00:30:00'),
      },
    },
  );
  const { id } = a.data.createAppointment;
  if (o.treatments) {
    await h.gql(
      people.james,
      'mutation ($i: CreateMedicalRecordInputType!) { createMedicalRecord(input: $i) { id } }',
      {
        i: {
          appointmentId: id,
          patientId,
          notes: 'n',
          diagnosis: 'd',
          visitSummary: 'All well',
          treatments: o.treatments,
        },
      },
    );
  }
  for (const s of ['checked_in', 'in_progress', 'completed'])
    await h.gql(
      people.james,
      `mutation { updateAppointmentStatus(id: "${id}", status: ${s}) { id } }`,
    );
  return id;
};
const INVOICE =
  'id number status totalCents paidCents balanceCents dueDate items { description totalCents } payments { amountCents kind } instalments { amountCents dueDate }';
const generate = (a: string, who = people.grace) =>
  h.gql(who, `mutation { generateInvoice(appointmentId: "${a}") { ${INVOICE} } }`);
let keys = 0;
const pay = (id: string, i: object, who = people.grace) =>
  h.gql(
    who,
    `mutation ($id: ID!, $i: PaymentInputType!) { recordPayment(invoiceId: $id, input: $i) { ${INVOICE} } }`,
    { id, i: { method: 'card', idempotencyKey: `k${keys++}`, ...i } },
  );
const invoiced = async (cents = 10_000) =>
  (await generate(await visit({ treatments: [{ name: 'Exam', costCents: cents }] }))).data
    .generateInvoice;

describe('invoices', () => {
  it('itemises treatments with tax and tells the owner', async () => {
    const a = await visit({
      treatments: [
        { name: 'Exam', costCents: 9500 },
        { name: 'Tablets', costCents: 333, quantity: 3 },
      ],
    });
    const inv = (await generate(a)).data.generateInvoice;
    expect(inv).toMatchObject({
      status: 'issued',
      totalCents: 9500 + 999 + 950 + 100,
      paidCents: 0,
      number: expect.stringMatching(/^INV-\d{5}$/),
    });
    expect(inv.items.map((i: any) => i.totalCents)).toEqual([9500, 999]);
    expect(
      await h.bondi('SELECT 1 FROM notifications WHERE dedupe_key LIKE $1', [
        `invoice_issued:${inv.id}%`,
      ]),
    ).not.toEqual([]);
  });

  it('is idempotent, even when called at the same time', async () => {
    const a = await visit({ treatments: [{ name: 'X', costCents: 100 }] });
    const results = await Promise.allSettled([generate(a), generate(a), generate(a)]);
    await generate(a);
    expect(results.some((r) => r.status === 'fulfilled' && r.value.data?.generateInvoice)).toBe(
      true,
    );
    expect(
      await h.bondi(`SELECT 1 FROM invoices WHERE appointment_id = $1 AND status <> 'void'`, [a]),
    ).toHaveLength(1);
  });

  it('charges the standard fee when no treatment was recorded, using clinic prices', async () => {
    expect((await generate(await visit())).data.generateInvoice.items).toEqual([
      { description: 'Standard consultation', totalCents: 9500 },
    ]);
    expect(
      (await generate(await visit({ type: 'follow_up' }))).data.generateInvoice.items[0].totalCents,
    ).toBe(6000);
    await h.gql(
      people.sarah,
      'mutation { saveServiceItem(input: { code: "CONSULT", name: "Consult", category: "Consultation", unitPriceCents: 8000, taxRateBp: 1000 }) { tenantId } }',
    );
    expect((await generate(await visit())).data.generateInvoice.items[0].totalCents).toBe(8000);
    const list = (await h.gql(people.grace, '{ serviceItems { code unitPriceCents } }')).data
      .serviceItems;
    expect(list.filter((s: any) => s.code === 'CONSULT')).toEqual([
      { code: 'CONSULT', unitPriceCents: 8000 },
    ]);
  });

  it('only bills completed visits', async () => {
    const start = '2033-06-01T00:00:00Z';
    const a = await h.gql(
      people.grace,
      'mutation ($i: CreateAppointmentInputType!) { createAppointment(input: $i) { id } }',
      {
        i: {
          patientId: ids.biscuit,
          vetId: ids.james,
          type: 'consultation',
          startTime: start,
          endTime: start.replace('00:00:00', '00:30:00'),
        },
      },
    );
    expect((await generate(a.data.createAppointment.id)).code).toBe('VALIDATION_ERROR');
    expect((await generate(ids.juniper)).code).toBe('NOT_FOUND');
  });

  it('takes split payments, refuses overpayment, and refunds', async () => {
    const inv = await invoiced();
    expect(
      (await pay(inv.id, { amountCents: 4000, kind: 'deposit' })).data.recordPayment,
    ).toMatchObject({ status: 'partially_paid', balanceCents: 7000 });
    expect((await pay(inv.id, { amountCents: 7001 })).fields).toEqual(['amountCents']);
    expect(
      (await pay(inv.id, { amountCents: 7000, method: 'cash' })).data.recordPayment,
    ).toMatchObject({ status: 'paid', balanceCents: 0 });
    expect((await pay(inv.id, { amountCents: 1 })).code).toBe('VALIDATION_ERROR');
    expect((await pay(inv.id, { amountCents: 20_000, kind: 'refund' })).fields).toEqual([
      'amountCents',
    ]);
    const refunded = (await pay(inv.id, { amountCents: 11_000, kind: 'refund' })).data
      .recordPayment;
    expect(refunded).toMatchObject({ status: 'issued', paidCents: 0 });
    expect(refunded.payments.map((p: any) => p.amountCents)).toEqual([4000, 7000, -11_000]);
  });

  it('records one payment per idempotency key and never overpays under concurrency', async () => {
    const inv = await invoiced();
    await Promise.all(
      [1, 2, 3].map(() => pay(inv.id, { amountCents: 5000, idempotencyKey: 'same' })),
    );
    const results = await Promise.all([1, 2, 3].map(() => pay(inv.id, { amountCents: 6000 })));
    expect(results.filter((r) => !r.code)).toHaveLength(1);
    const [sum] = await h.bondi<{ n: number }>(
      'SELECT sum(amount_cents)::bigint AS n FROM payments WHERE invoice_id = $1',
      [inv.id],
    );
    expect(sum!.n).toBe(11_000);
  });

  it('spreads a balance over a plan to the cent', async () => {
    const inv = await invoiced(9091);
    const plan = (instalments: number, id = inv.id) =>
      h.gql(
        people.grace,
        `mutation { createPaymentPlan(input: { invoiceId: "${id}", instalments: ${instalments}, firstDueDate: "2033-07-01", intervalWeeks: 4 }) { ${INVOICE} } }`,
      );
    const r = (await plan(3)).data.createPaymentPlan;
    expect(r.instalments.reduce((n: number, i: any) => n + i.amountCents, 0)).toBe(r.totalCents);
    expect(r.instalments.map((i: any) => i.dueDate)).toEqual([
      '2033-07-01',
      '2033-07-29',
      '2033-08-26',
    ]);
    expect(r.dueDate).toBe('2033-08-26');
    expect((await plan(2)).data.createPaymentPlan.instalments).toHaveLength(2);
    const paid = await invoiced(1000);
    await pay(paid.id, { amountCents: 1100 });
    expect((await plan(2, paid.id)).code).toBe('VALIDATION_ERROR');
  });

  it('voids unpaid invoices only', async () => {
    const inv = await invoiced();
    const doVoid = (id: string) =>
      h.gql(people.sarah, `mutation { voidInvoice(id: "${id}") { status balanceCents } }`);
    await pay(inv.id, { amountCents: 100 });
    expect((await doVoid(inv.id)).code).toBe('VALIDATION_ERROR');
    const other = await invoiced();
    expect((await doVoid(other.id)).data.voidInvoice).toEqual({ status: 'void', balanceCents: 0 });
    expect((await doVoid(other.id)).data.voidInvoice.status).toBe('void');
    expect(
      (await h.gql(people.james, `mutation { voidInvoice(id: "${other.id}") { id } }`)).code,
    ).toBe('FORBIDDEN');
  });

  it('lists, filters, summarises and renders PDFs', async () => {
    const list = async (f: object) =>
      (
        await h.gql(
          people.grace,
          'query ($f: InvoiceFilterInput) { invoices(filters: $f, pagination: { first: 5 }) { totalCount edges { node { status owner { fullName } } } } }',
          { f },
        )
      ).data.invoices;
    expect(
      (await list({ status: ['overdue'] })).edges.every((e: any) => e.node.status === 'overdue'),
    ).toBe(true);
    expect(
      (await list({ search: 'Elena' })).edges.every(
        (e: any) => e.node.owner.fullName === 'Elena Rossi',
      ),
    ).toBe(true);
    expect((await list({ ownerId: ids.davidOwner })).totalCount).toBeGreaterThan(0);
    const s = (
      await h.gql(
        people.grace,
        '{ billingSummary { outstandingCents overdueCents overdueCount needsReviewCount collectedTodayCents } }',
      )
    ).data.billingSummary;
    expect(s.outstandingCents).toBeGreaterThanOrEqual(s.overdueCents);
    const inv = await invoiced();
    const url = (await h.gql(people.grace, `mutation { invoicePdfUrl(id: "${inv.id}") }`)).data
      .invoicePdfUrl;
    const pdf = await h.http().get(url.replace('http://api.test', '')).buffer(true);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(
      (await h.gql(people.grace, `{ invoice(id: "${inv.id}") { number } }`)).data.invoice.number,
    ).toBe(inv.number);
  });

  it('leaves a placeholder for review, which a later run replaces', async () => {
    const a = await visit({ treatments: [{ name: 'X', costCents: 500 }] });
    const billing = h.app.get(BillingService, { strict: false });
    await h.t.db.asTenant(ids.bondi, async () => undefined);
    const db = h.app.get<import('@vetos/db').Database>(DATABASE);
    await db.asTenant(ids.bondi, () => billing.markForReview(a));
    await db.asTenant(ids.bondi, () => billing.markForReview(a));
    expect(
      (
        await h.gql(
          people.grace,
          '{ invoices(filters: { status: [needs_review] }) { totalCount } }',
        )
      ).data.invoices.totalCount,
    ).toBe(1);
    expect((await generate(a)).data.generateInvoice).toMatchObject({
      status: 'issued',
      totalCents: 550,
    });
  });
});

describe('online payments', () => {
  const hook = (event: object, secret = h.config.FILE_SIGNING_SECRET) => {
    const body = JSON.stringify(event);
    return h
      .http()
      .post('/webhooks/payments')
      .set('content-type', 'application/json')
      .set('stripe-signature', hmacSign(secret, body))
      .send(body);
  };

  it('checks out, applies the webhook once, and rejects forgeries', async () => {
    const inv = await invoiced();
    const url = new URL(
      (await h.gql(people.david, `mutation { payMyInvoice(id: "${inv.id}") }`)).data.payMyInvoice,
    );
    expect(url.origin).toBe('http://portal.test');
    const event = JSON.parse(url.searchParams.get('body')!);
    expect(event.amountCents).toBe(11_000);
    expect((await hook(event, 'wrong-secret')).status).toBe(400);
    expect((await hook(event)).body).toEqual({ received: true });
    expect((await hook(event)).body).toEqual({ received: true });
    const after = (
      await h.gql(
        people.david,
        `{ myInvoice(id: "${inv.id}") { status paidCents payments { amountCents } } }`,
      )
    ).data.myInvoice;
    expect(after).toEqual({
      status: 'paid',
      paidCents: 11_000,
      payments: [{ amountCents: 11_000 }],
    });
    expect((await h.gql(people.david, `mutation { payMyInvoice(id: "${inv.id}") }`)).code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('acknowledges and escalates money it cannot apply', async () => {
    const inv = await invoiced();
    await pay(inv.id, { amountCents: 11_000 });
    const r = await hook({
      id: 'late',
      tenantId: ids.bondi,
      invoiceId: inv.id,
      amountCents: 11_000,
      reference: 'r',
    });
    expect(r.status).toBe(200);
    expect(
      await h.bondi(`SELECT 1 FROM notifications WHERE dedupe_key LIKE 'payment-unapplied:late%'`),
    ).not.toEqual([]);
  });

  it('cannot pay into another clinic’s invoice', async () => {
    const inv = await invoiced();
    await hook({
      id: 'cross',
      tenantId: ids.freo,
      invoiceId: inv.id,
      amountCents: 11_000,
      reference: 'r',
    });
    expect(
      (await h.gql(people.grace, `{ invoice(id: "${inv.id}") { paidCents } }`)).data.invoice
        .paidCents,
    ).toBe(0);
  });
});

describe('portal', () => {
  it('shows an owner only their own animals, visits and invoices', async () => {
    const pets = (await h.gql(people.david, '{ myPets { id name } }')).data.myPets;
    expect(pets.map((p: any) => p.name)).toEqual(['Biscuit', 'Waffles']);
    expect((await h.gql(people.david, `{ myPet(id: "${ids.miso}") { id } }`)).code).toBe(
      'NOT_FOUND',
    );
    const inv = await invoiced();
    expect((await h.gql(people.elena, `{ myInvoice(id: "${inv.id}") { id } }`)).code).toBe(
      'NOT_FOUND',
    );
    expect((await h.gql(people.elena, `mutation { payMyInvoice(id: "${inv.id}") }`)).code).toBe(
      'NOT_FOUND',
    );
    expect(
      (await h.gql(people.elena, `mutation { exportPetRecords(petId: "${ids.biscuit}") }`)).code,
    ).toBe('NOT_FOUND');
    expect(
      (
        await h.gql(
          people.elena,
          `mutation { updateMyPet(id: "${ids.biscuit}", input: { name: "X", species: dog }) { id } }`,
        )
      ).code,
    ).toBe('NOT_FOUND');
  });

  it('shows visit summaries and never clinical notes', async () => {
    await visit({ treatments: [{ name: 'Exam', costCents: 1 }] });
    const r = await h.gql(
      people.david,
      '{ myAppointments { status medicalRecord { notes diagnosis visitSummary treatments { name costCents } } } }',
    );
    const records = r.data.myAppointments.map((a: any) => a.medicalRecord).filter(Boolean);
    expect(records.some((m: any) => m.visitSummary === 'All well')).toBe(true);
    expect(records.every((m: any) => m.notes === null && m.diagnosis === null)).toBe(true);
  });

  it('books an offered slot with any vet, then cancels it', async () => {
    h.clock.now = new Date('2032-04-01T00:00:00Z');
    await h.gql(people.sarah, 'mutation ($i: ShiftInputType!) { createShift(input: $i) { id } }', {
      i: { userId: ids.amara, date: '2032-04-06', startTime: '09:00', endTime: '10:00' },
    });
    const slots = (
      await h.gql(
        people.david,
        '{ bookableSlots(date: "2032-04-06", type: consultation) { startTime vetName } bookableVets { fullName } }',
      )
    ).data;
    expect(slots.bookableSlots).toHaveLength(2);
    const book = (startTime: string, patientId: string = ids.biscuit) =>
      h.gql(
        people.david,
        'mutation ($i: BookAppointmentInputType!) { bookAppointment(input: $i) { id status vet { fullName } } }',
        { i: { patientId, type: 'consultation', startTime } },
      );
    const ok = await book(slots.bookableSlots[0].startTime);
    expect(ok.data.bookAppointment).toMatchObject({
      status: 'confirmed',
      vet: { fullName: 'Dr Amara Nwosu' },
    });
    expect((await book(slots.bookableSlots[0].startTime)).fields).toEqual(['startTime']);
    expect((await book('2032-04-06T03:00:00Z')).fields).toEqual(['startTime']);
    expect((await book(slots.bookableSlots[1].startTime, ids.miso)).code).toBe('NOT_FOUND');
    const cancel = (id: string, who = people.david) =>
      h.gql(who, `mutation { cancelMyAppointment(id: "${id}") { status cancelReason } }`);
    expect((await cancel(ok.data.bookAppointment.id, people.elena)).code).toBe('NOT_FOUND');
    expect((await cancel(ok.data.bookAppointment.id)).data.cancelMyAppointment.status).toBe(
      'cancelled',
    );
    const soon = new Date(Date.now() + 60 * 60_000).toISOString();
    const late = await h.gql(
      people.grace,
      'mutation ($i: CreateAppointmentInputType!) { createAppointment(input: $i) { id } }',
      {
        i: {
          patientId: ids.biscuit,
          vetId: ids.amara,
          type: 'grooming',
          startTime: soon,
          endTime: new Date(Date.parse(soon) + 60_000).toISOString(),
        },
      },
    );
    if (late.data)
      expect((await cancel(late.data.createAppointment.id)).errors![0]!.message).toContain(
        'call the clinic',
      );
  });

  it('manages pets, photos and the profile', async () => {
    const added = await h.gql(
      people.elena,
      'mutation { addMyPet(input: { name: "Fig", species: rabbit }) { id allergies } }',
    );
    expect(added.data.addMyPet.allergies).toEqual([]);
    const { id } = added.data.addMyPet;
    expect(
      (
        await h.gql(
          people.elena,
          `mutation { updateMyPet(id: "${id}", input: { name: "Figgy", species: rabbit, colour: "White" }) { name colour } }`,
        )
      ).data.updateMyPet,
    ).toEqual({ name: 'Figgy', colour: 'White' });
    const photo = (i: object) =>
      h.gql(
        people.elena,
        'mutation ($i: PetPhotoInput!) { requestPetPhoto(input: $i) { uploadUrl attachment { id } } }',
        { i: { petId: id, fileName: '../fig.png', fileType: 'image/png', sizeBytes: 100, ...i } },
      );
    expect((await photo({ fileType: 'application/pdf' })).fields).toEqual(['fileType']);
    expect((await photo({ sizeBytes: 11_000_000 })).fields).toEqual(['sizeBytes']);
    const ticket = (await photo({})).data.requestPetPhoto;
    const done = (who = people.elena) =>
      h.gql(
        who,
        `mutation { completePetPhoto(attachmentId: "${ticket.attachment.id}") { status fileName } }`,
      );
    expect((await done(people.david)).code).toBe('NOT_FOUND');
    await h.http().put(ticket.uploadUrl.replace('http://api.test', '')).send(Buffer.from('x'));
    expect((await done()).data.completePetPhoto).toEqual({
      status: 'scanning',
      fileName: '.._fig.png',
    });
    const p = await h.gql(
      people.elena,
      'mutation { updateMyProfile(input: { fullName: "Elena R", email: "elena@vetos.local", phone: "0400 999 888" }) { fullName phone } }',
    );
    expect(p.data.updateMyProfile).toEqual({ fullName: 'Elena R', phone: '+61400999888' });
    expect((await h.gql(people.elena, '{ myClinic { name } }')).data.myClinic.name).toBe(
      'Bondi Harbour Vets',
    );
  });

  it('exports a pet’s records and an invoice as PDFs', async () => {
    const url = (
      await h.gql(people.david, `mutation { exportPetRecords(petId: "${ids.biscuit}") }`)
    ).data.exportPetRecords;
    expect(
      (await h.http().get(url.replace('http://api.test', ''))).headers['content-type'],
    ).toContain('pdf');
    const inv = await invoiced();
    expect(
      (await h.gql(people.david, `mutation { myInvoicePdf(id: "${inv.id}") }`)).data.myInvoicePdf,
    ).toContain('signature=');
  });
});

describe('messaging', () => {
  const send = (who: typeof people.david, i: object) =>
    h.gql(
      who,
      'mutation ($i: MessageInputType!) { sendMessage(input: $i) { id subject messages { body fromOwner senderName } } }',
      { i },
    );

  it('carries a conversation both ways, encrypted and private', async () => {
    const t = (await send(people.david, { subject: 'Limp', body: 'He is limping' })).data
      .sendMessage;
    const [row] = await h.bondi<{ body_enc: string }>(
      'SELECT body_enc FROM messages WHERE thread_id = $1',
      [t.id],
    );
    expect(row!.body_enc).not.toContain('limping');
    const inbox = async () =>
      (
        await h.gql(
          people.grace,
          '{ messageThreads { edges { node { id unreadCount owner { fullName } } } } }',
        )
      ).data.messageThreads.edges
        .map((e: any) => e.node)
        .find((n: any) => n.id === t.id);
    expect(await inbox()).toMatchObject({ unreadCount: 1, owner: { fullName: 'David Marsh' } });
    await h.gql(people.grace, `mutation { markThreadRead(id: "${t.id}") }`);
    expect((await inbox()).unreadCount).toBe(0);
    const reply = await send(people.grace, { threadId: t.id, body: 'Bring him in' });
    expect(reply.data.sendMessage.messages.map((m: any) => m.fromOwner)).toEqual([true, false]);
    expect(
      (await h.gql(people.david, `{ messageThread(id: "${t.id}") { messages { senderName } } }`))
        .data.messageThread.messages[1].senderName,
    ).toBe('Grace Pham');
    for (const q of [
      `{ messageThread(id: "${t.id}") { id } }`,
      `mutation { markThreadRead(id: "${t.id}") }`,
    ])
      expect((await h.gql(people.elena, q)).code).toBe('NOT_FOUND');
    expect((await send(people.elena, { threadId: t.id, body: 'hi' })).code).toBe('NOT_FOUND');
    expect(
      (await h.gql(people.elena, '{ messageThreads { totalCount } }')).data.messageThreads
        .totalCount,
    ).toBe(0);
    const [note] = await h.bondi<{ payload: { body: string } }>(
      `SELECT payload FROM notifications WHERE type = 'message_received' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(note!.payload.body).toBe('Sign in to read and reply.');
  });

  it('needs a recipient and a subject', async () => {
    expect((await send(people.grace, { body: 'x', subject: 's' })).fields).toEqual(['ownerId']);
    expect((await send(people.grace, { body: 'x', ownerId: ids.davidOwner })).fields).toEqual([
      'subject',
    ]);
    expect(
      (await send(people.grace, { body: 'x', subject: 's', ownerId: ids.davidOwner })).data
        .sendMessage.subject,
    ).toBe('s');
  });
});

describe('notifications', () => {
  it('lists, counts, reads and respects preferences per role', async () => {
    const count = async () =>
      (await h.gql(people.sarah, '{ unreadNotificationCount }')).data.unreadNotificationCount;
    expect(await count()).toBeGreaterThan(0);
    const first = (
      await h.gql(
        people.sarah,
        '{ notifications(pagination: { first: 1 }) { edges { node { id title readAt } } } }',
      )
    ).data.notifications.edges[0].node;
    const before = await count();
    await h.gql(people.sarah, `mutation { markNotificationsRead(ids: ["${first.id}"]) }`);
    expect(await count()).toBe(before - 1);
    await h.gql(people.sarah, 'mutation { markNotificationsRead }');
    expect(await count()).toBe(0);
    const types = async (who: typeof people.david) =>
      (await h.gql(who, '{ notificationPreferences { type channels } }')).data
        .notificationPreferences;
    expect((await types(people.david)).map((p: any) => p.type)).toContain('vaccination_due');
    expect((await types(people.james)).map((p: any) => p.type)).not.toContain('job_failed');
    const set = (type: string) =>
      h.gql(
        people.david,
        `mutation { setNotificationPreference(input: { type: "${type}", channels: [sms, sms] }) { type channels } }`,
      );
    expect(
      (await set('vaccination_due')).data.setNotificationPreference.find(
        (p: any) => p.type === 'vaccination_due',
      ).channels,
    ).toEqual(['sms']);
    expect((await set('job_failed')).fields).toEqual(['type']);
    expect((await set('nonsense')).fields).toEqual(['type']);
  });
});

describe('staff and rosters', () => {
  const input = {
    fullName: 'Sam Reed',
    email: 'sam@x.io',
    role: 'nurse',
    title: 'Nurse',
    qualifications: ['Cert IV'],
    assignedTenantIds: [ids.freo, ids.bondi],
  };

  it('creates, updates, assigns and deactivates', async () => {
    const provision = vi.spyOn(h.app.get(IDENTITY) as any, 'provision');
    const created = await h.gql(
      people.sarah,
      'mutation ($i: StaffInputType!) { createStaff(input: $i) { id qualifications assignedClinicIds } }',
      { i: input },
    );
    expect(created.data.createStaff).toMatchObject({
      qualifications: ['Cert IV'],
      assignedClinicIds: [ids.freo],
    });
    expect(provision).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'nurse', tenantId: ids.bondi, orgId: ids.org }),
    );
    const { id } = created.data.createStaff;
    const updated = await h.gql(
      people.sarah,
      'mutation ($id: ID!, $i: StaffInputType!) { updateStaff(id: $id, input: $i) { role assignedClinicIds } }',
      { id, i: { ...input, role: 'receptionist', assignedTenantIds: [] } },
    );
    expect(updated.data.updateStaff).toEqual({ role: 'receptionist', assignedClinicIds: [] });
    const active = (who: typeof people.sarah, target: string, v: boolean) =>
      h.gql(who, `mutation { setStaffActive(id: "${target}", active: ${v}) { active } }`);
    expect((await active(people.sarah, id, false)).data.setStaffActive.active).toBe(false);
    expect(
      (await h.gql(people.sarah, '{ staff { id } }')).data.staff.map((s: any) => s.id),
    ).not.toContain(id);
    expect(
      (await h.gql(people.sarah, '{ staff(includeInactive: true) { id } }')).data.staff.map(
        (s: any) => s.id,
      ),
    ).toContain(id);
    expect((await active(people.sarah, ids.sarah, false)).code).toBe('VALIDATION_ERROR');
    expect((await active(people.sarah, ids.raj, false)).code).toBe('NOT_FOUND');
  });

  it('blocks self-promotion and locks out a deactivated user at once', async () => {
    const self = await h.gql(
      people.sarah,
      'mutation ($id: ID!, $i: StaffInputType!) { updateStaff(id: $id, input: $i) { id } }',
      { id: ids.sarah, i: { ...input, email: 'sarah@vetos.local', role: 'vet' } },
    );
    expect(self.fields).toEqual(['role']);
    expect((await h.gql(people.noah, '{ me { id } }')).code).toBeUndefined();
    await h.gql(
      people.sarah,
      `mutation { setStaffActive(id: "${ids.noah}", active: false) { id } }`,
    );
    expect((await h.gql(people.noah, '{ me { id } }')).code).toBe('UNAUTHENTICATED');
    await h.gql(
      people.sarah,
      `mutation { setStaffActive(id: "${ids.noah}", active: true) { id } }`,
    );
    expect((await h.gql(people.noah, '{ me { id } }')).code).toBeUndefined();
  });

  it('rosters without overlaps or leave clashes', async () => {
    const shift = (i: object) =>
      h.gql(
        people.sarah,
        'mutation ($i: ShiftInputType!) { createShift(input: $i) { id startTime userName } }',
        {
          i: { userId: ids.grace, date: '2033-01-04', startTime: '09:00', endTime: '17:00', ...i },
        },
      );
    const s = await shift({});
    expect(s.data.createShift).toMatchObject({
      startTime: '2033-01-03T22:00:00.000Z',
      userName: 'Grace Pham',
    });
    expect((await shift({ startTime: '16:00', endTime: '18:00' })).fields).toEqual(['startTime']);
    const leave = await h.gql(
      people.grace,
      'mutation { addUnavailability(input: { from: "2033-01-05", to: "2033-01-06", reason: "Leave" }) { id userName } }',
    );
    expect((await shift({ date: '2033-01-05' })).fields).toEqual(['date']);
    const range = '(dateRange: { from: "2033-01-01", to: "2033-01-10" })';
    const r = (
      await h.gql(people.james, `{ shifts${range} { userName } unavailability${range} { reason } }`)
    ).data;
    expect([r.shifts.length, r.unavailability[0].reason]).toEqual([1, 'Leave']);
    const remove = (who: typeof people.sarah) =>
      h.gql(who, `mutation { removeUnavailability(id: "${leave.data.addUnavailability.id}") }`);
    expect((await remove(people.james)).code).toBe('NOT_FOUND');
    expect(
      (
        await h.gql(
          people.james,
          `mutation { addUnavailability(input: { userId: "${ids.grace}", from: "2033-02-01", to: "2033-02-01" }) { id } }`,
        )
      ).code,
    ).toBe('FORBIDDEN');
    expect((await remove(people.sarah)).data.removeUnavailability).toBe(true);
    expect(
      (await h.gql(people.james, `mutation { deleteShift(id: "${s.data.createShift.id}") }`)).code,
    ).toBe('FORBIDDEN');
    expect(
      (await h.gql(people.sarah, `mutation { deleteShift(id: "${s.data.createShift.id}") }`)).data
        .deleteShift,
    ).toBe(true);
    expect((await h.gql(people.grace, '{ vets { fullName } }')).data.vets).toHaveLength(2);
  });
});

describe('reporting', () => {
  const to = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
  const CLINIC = `query ($c: ID!) { clinicDashboard(clinicId: $c, dateRange: { from: "${from}", to: "${to}" }) { appointments completed revenueCents noShowRate averageConsultMinutes daily { date appointments revenueCents } byType { name count } staff { name utilisation } } }`;
  const GROUP = `query ($o: ID!) { groupDashboard(orgId: $o, dateRange: { from: "${from}", to: "${to}" }) { revenueCents appointments clinics { clinicId name revenueCents noShowRate utilisation patientsPerStaff recordCompliance } busiestDays { name count } topServices { name valueCents } daily { date } } }`;

  it('summarises a clinic, matching the ledger', async () => {
    const d = (await h.gql(people.sarah, CLINIC, { c: ids.bondi })).data.clinicDashboard;
    const [ledger] = await h.bondi<{ n: number }>(
      `SELECT sum(amount_cents)::bigint AS n FROM payments WHERE (received_at AT TIME ZONE 'Australia/Sydney')::date BETWEEN $1 AND $2`,
      [from, to],
    );
    expect(d.revenueCents).toBe(ledger!.n);
    expect(d.daily.reduce((n: number, x: any) => n + x.revenueCents, 0)).toBe(ledger!.n);
    expect(d.daily).toHaveLength(61);
    expect(d.byType.reduce((n: number, x: any) => n + x.count, 0)).toBe(d.appointments);
    expect(d.noShowRate).toBeGreaterThan(0);
    expect(d.averageConsultMinutes).toBeGreaterThan(5);
    expect(d.staff.length).toBeGreaterThan(0);
    expect(d.staff.every((s: any) => s.utilisation >= 0 && s.utilisation <= 1)).toBe(true);
  });

  it('keeps clinics apart and lets the group compare them', async () => {
    expect((await h.gql(people.sarah, CLINIC, { c: ids.freo })).code).toBe('FORBIDDEN');
    expect((await h.gql(people.sarah, GROUP, { o: ids.org })).code).toBe('FORBIDDEN');
    expect((await h.gql(people.michelle, GROUP, { o: ids.bondi })).code).toBe('FORBIDDEN');
    const g = (await h.gql(people.michelle, GROUP, { o: ids.org })).data.groupDashboard;
    expect(g.clinics).toHaveLength(2);
    expect(g.revenueCents).toBe(g.clinics.reduce((n: number, c: any) => n + c.revenueCents, 0));
    expect(g.busiestDays[0].name).toBe('Monday');
    expect(g.topServices[0].valueCents).toBeGreaterThan(0);
    expect(
      (await h.gql(people.michelle, CLINIC, { c: ids.freo })).data.clinicDashboard.appointments,
    ).toBeGreaterThan(0);
    expect((await h.gql(people.michelle, CLINIC, { c: ids.org })).code).toBe('FORBIDDEN');
    expect((await h.gql(people.super, CLINIC, { c: ids.freo })).code).toBeUndefined();
  });

  it.each(['revenue', 'appointments', 'outstanding', 'staff_utilisation'])(
    'exports %s as CSV and PDF',
    async (kind) => {
      for (const format of ['csv', 'pdf']) {
        const r = await h.gql(
          people.michelle,
          'mutation ($i: ReportRequestInputType!) { requestReport(input: $i) { id status downloadUrl } }',
          { i: { kind, format, from, to } },
        );
        expect(r.data.requestReport).toMatchObject({ status: 'queued', downloadUrl: null });
        const reports = h.app.get(ReportingService, { strict: false });
        await reports.build(r.data.requestReport.id);
        await reports.build(r.data.requestReport.id);
        const e = (
          await h.gql(people.michelle, '{ reportExports { id status downloadUrl } }')
        ).data.reportExports.find((x: any) => x.id === r.data.requestReport.id);
        expect(e.status).toBe('ready');
        const file = await h.http().get(e.downloadUrl.replace('http://api.test', '')).buffer(true);
        expect(file.status).toBe(200);
        if (format === 'csv' && kind === 'revenue')
          expect(file.text).toMatch(/Clinic,Date,Method,Amount[\s\S]*Bondi[\s\S]*Fremantle/);
      }
    },
  );

  it('limits what can be requested and reports failure', async () => {
    const ask = (who: typeof people.sarah, i: object) =>
      h.gql(
        who,
        'mutation ($i: ReportRequestInputType!) { requestReport(input: $i) { id params } }',
        { i: { kind: 'revenue', format: 'csv', from, to, ...i } },
      );
    expect((await ask(people.sarah, { tenantIds: [ids.freo] })).code).toBe('FORBIDDEN');
    expect((await ask(people.sarah, {})).data.requestReport.params.tenantIds).toEqual([ids.bondi]);
    expect((await ask(people.michelle, { tenantIds: [ids.org] })).code).toBe('FORBIDDEN');
    expect((await ask(people.super, {})).code).toBe('VALIDATION_ERROR');
    const r = await ask(people.sarah, {});
    await h.app.get(ReportingService, { strict: false }).fail(r.data.requestReport.id, 'Sorry');
    const list = (await h.gql(people.sarah, '{ reportExports { status error } }')).data
      .reportExports;
    expect(list[0]).toEqual({ status: 'failed', error: 'Sorry' });
  });
});

describe('jobs', () => {
  const dead = async (job: string, payload: object, id: string) => {
    const [row] = await h.bondi<{ id: string }>(
      `INSERT INTO dead_letters (tenant_id, queue, job_name, job_id, payload, error, attempts) VALUES ($1, 'default', $2, $3, $4, 'x', 4) RETURNING id`,
      [ids.bondi, job, id, JSON.stringify(payload)],
    );
    return row!.id;
  };

  it('shows queues and dead letters, retries and dismisses', async () => {
    expect(
      (await h.gql(people.sarah, '{ queueStatistics { queue failed } }')).data.queueStatistics,
    ).toEqual([{ queue: 'default', failed: 3 }]);
    const [n] = await h.bondi<{ id: string }>(
      `INSERT INTO notifications (tenant_id, user_id, type, channel, status, dedupe_key) VALUES ($1, $2, 'invoice_issued', 'email', 'failed', 'dl') RETURNING id`,
      [ids.bondi, ids.david],
    );
    const id = await dead(
      'notification.deliver',
      { tenantId: ids.bondi, notificationId: n!.id },
      'j1',
    );
    expect(
      (await h.gql(people.sarah, '{ deadLetters { id jobName } }')).data.deadLetters[0],
    ).toEqual({ id, jobName: 'notification.deliver' });
    const retry = (x: string) =>
      h.gql(people.sarah, `mutation { retryDeadLetter(id: "${x}") { resolvedAt } }`);
    expect((await retry(id)).data.retryDeadLetter.resolvedAt).toBeTruthy();
    expect(h.queue.jobs.at(-1)).toMatchObject({
      name: 'notification.deliver',
      jobId: `retry-${id}`,
    });
    expect(
      (
        await h.bondi<{ status: string }>('SELECT status FROM notifications WHERE id = $1', [n!.id])
      )[0]!.status,
    ).toBe('pending');
    expect((await retry(id)).code).toBe('NOT_FOUND');
    const file = await dead(
      'attachment.process',
      { tenantId: ids.bondi, attachmentId: ids.biscuit },
      'j2',
    );
    expect((await retry(file)).code).toBeUndefined();
    expect((await retry(await dead('gone.job', {}, 'j3'))).code).toBe('VALIDATION_ERROR');
    const other = await dead(
      'invoice.generate',
      { tenantId: ids.bondi, appointmentId: ids.biscuit },
      'j4',
    );
    expect(
      (await h.gql(people.sarah, `mutation { dismissDeadLetter(id: "${other}") { resolvedAt } }`))
        .data.dismissDeadLetter.resolvedAt,
    ).toBeTruthy();
    expect((await h.gql(people.james, '{ deadLetters { id } }')).code).toBe('FORBIDDEN');
  });
});

describe('health', () => {
  it('reports readiness, build details and degraded dependencies', async () => {
    const ready = await h.http().get('/health/ready');
    expect(ready.body).toMatchObject({ ready: true, version: 'dev' });
    const health = await h.http().get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({
      status: 'degraded',
      checks: {
        database: { status: 'up' },
        redis: { status: 'up' },
        identityProvider: { status: 'down' },
      },
    });
  });

  it('fails readiness when the database is down', async () => {
    const spy = vi
      .spyOn(h.app.get<import('@vetos/db').Database>(DATABASE), 'ping')
      .mockRejectedValue(new Error('down'));
    expect((await h.http().get('/health/ready')).status).toBe(503);
    expect((await h.http().get('/health')).body.status).toBe('down');
    spy.mockRestore();
    expect((await h.http().get('/missing')).status).toBe(404);
  });
});
