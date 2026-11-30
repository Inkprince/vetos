import { createServer } from 'node:net';
import { JsonLogger } from '@vetos/utils/server';
import { buildSchema, parse, validate } from 'graphql';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Auth0IdentityAdapter,
  SalesforceCrmAdapter,
  UnmanagedIdentityAdapter,
} from '../src/adapters/directory';
import { ProviderClient } from '../src/adapters/http';
import {
  LogEmailAdapter,
  LogSmsAdapter,
  SendGridEmailAdapter,
  TwilioSmsAdapter,
} from '../src/adapters/messaging';
import { FakePaymentAdapter, StripePaymentAdapter } from '../src/adapters/payments';
import { ClamAvScannerAdapter, SignatureScannerAdapter } from '../src/adapters/scanner';
import { JsonScalar } from '../src/common/graphql';
import { measure, operationLimits } from '../src/common/limits';
import { RedisRateLimiter, cached } from '../src/common/rate-limit';
import { loadConfig } from '../src/config';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const mail = {
  to: 'a@b.com',
  subject: 's',
  text: 't',
  html: '<p>t</p>',
  attachments: [{ name: 'i.pdf', type: 'application/pdf', content: Buffer.from('x') }],
};

describe('provider client', () => {
  it('refuses hosts outside the allowlist and plain http', async () => {
    const c = new ProviderClient('x');
    for (const url of [
      'https://169.254.169.254/latest',
      'http://api.sendgrid.com/',
      'https://api.sendgrid.com.evil.io/',
      'https://evil-salesforce.com/',
    ]) {
      await expect(c.request(url, {})).rejects.toThrow('not allowed');
    }
  });

  it('opens the circuit on outages but not on rejected requests', async () => {
    let status = 400;
    let calls = 0;
    server.use(
      http.get('https://api.twilio.com/x', () => {
        calls += 1;
        return new HttpResponse(null, { status });
      }),
    );
    const c = new ProviderClient('x');
    const go = () => c.request('https://api.twilio.com/x', {});
    for (let i = 0; i < 6; i += 1) expect((await go()).status).toBe(400);
    status = 503;
    for (let i = 0; i < 5; i += 1) await expect(go()).rejects.toThrow('503');
    await expect(go()).rejects.toThrow('is open');
    expect(calls).toBe(11);
  });
});

describe('email and SMS', () => {
  it('sends through SendGrid', async () => {
    let body: any;
    server.use(
      http.post('https://api.sendgrid.com/v3/mail/send', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 202 });
      }),
    );
    const a = new SendGridEmailAdapter('key', 'from@x.io');
    await a.send(mail, 'id-1');
    expect(body.personalizations[0]).toEqual({
      to: [{ email: 'a@b.com' }],
      custom_args: { key: 'id-1' },
    });
    expect(body.attachments[0].content).toBe(Buffer.from('x').toString('base64'));
    server.use(
      http.post(
        'https://api.sendgrid.com/v3/mail/send',
        () => new HttpResponse(null, { status: 401 }),
      ),
    );
    await expect(a.send({ ...mail, attachments: [] }, 'id-2')).rejects.toThrow('SendGrid rejected');
  });

  it('sends through Twilio with an idempotency token', async () => {
    let headers: Headers | undefined;
    let form = '';
    server.use(
      http.post(
        'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json',
        async ({ request }) => {
          headers = request.headers;
          form = await request.text();
          return HttpResponse.json({}, { status: 201 });
        },
      ),
    );
    await new TwilioSmsAdapter('AC1', 'tok', '+61400000000').send('+61400111222', 'Hi', 'id-1');
    expect(headers!.get('i-twilio-idempotency-token')).toBe('id-1');
    expect(new URLSearchParams(form).get('To')).toBe('+61400111222');
  });

  it('logs locally without addresses or content', async () => {
    const lines: string[] = [];
    const logger = new JsonLogger({ service: 't', write: (l) => lines.push(l) });
    await new LogEmailAdapter(logger).send(mail, 'k');
    await new LogEmailAdapter(logger).send({ ...mail, attachments: undefined as never }, 'k');
    await new LogSmsAdapter(logger).send('+61400111222', 'Hi', 'k');
    expect(lines.join('')).not.toMatch(/a@b|61400/);
  });
});

describe('payments', () => {
  const secret = 'whsec_test';
  const stripe = new StripePaymentAdapter('sk_test_x', secret);
  const sign = (payload: string) =>
    new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret });
  const event = (type: string, object: object) =>
    JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const session = {
    id: 'cs_1',
    payment_status: 'paid',
    amount_total: 500,
    metadata: { tenantId: 't', invoiceId: 'i' },
  };

  it('accepts only signed, paid checkout events', () => {
    const parse_ = (p: string) => stripe.parseWebhook(Buffer.from(p), sign(p));
    expect(parse_(event('checkout.session.completed', session))).toEqual({
      id: 'evt_1',
      tenantId: 't',
      invoiceId: 'i',
      amountCents: 500,
      reference: 'cs_1',
    });
    expect(
      parse_(event('checkout.session.completed', { ...session, payment_status: 'unpaid' })),
    ).toBeNull();
    expect(parse_(event('checkout.session.completed', { ...session, metadata: null }))).toBeNull();
    expect(parse_(event('customer.created', {}))).toBeNull();
    expect(() => stripe.parseWebhook(Buffer.from('{}'), 'bad')).toThrow();
  });

  it('creates a checkout session carrying ids only', async () => {
    let form = '';
    server.use(
      http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
        form = await request.text();
        return HttpResponse.json({ id: 'cs', url: 'https://checkout.stripe.com/x' });
      }),
    );
    const req = {
      tenantId: 't',
      invoiceId: 'i',
      invoiceNumber: 'INV-1',
      amountCents: 500,
      currency: 'AUD',
      returnUrl: 'https://p/i',
    };
    expect(await stripe.createCheckout(req)).toEqual({ url: 'https://checkout.stripe.com/x' });
    expect(new URLSearchParams(form).get('line_items[0][price_data][unit_amount]')).toBe('500');
    server.use(
      http.post('https://api.stripe.com/v1/checkout/sessions', () =>
        HttpResponse.json({ id: 'cs', url: null }),
      ),
    );
    await expect(stripe.createCheckout(req)).rejects.toThrow('no checkout URL');
  });

  it('fake gateway round-trips and rejects forgeries', async () => {
    const fake = new FakePaymentAdapter('https://p', 'secret');
    const { url } = await fake.createCheckout({
      tenantId: 't',
      invoiceId: 'i',
      invoiceNumber: 'INV-1',
      amountCents: 5,
      currency: 'AUD',
      returnUrl: 'r',
    });
    const q = new URL(url).searchParams;
    expect(fake.parseWebhook(Buffer.from(q.get('body')!), q.get('signature')!)).toMatchObject({
      amountCents: 5,
    });
    expect(() => fake.parseWebhook(Buffer.from('{}'), 'x')).toThrow('Invalid signature');
  });
});

describe('malware scanning', () => {
  const eicar = Buffer.from(
    ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join(''),
  );

  it('recognises the test file', async () => {
    expect(await new SignatureScannerAdapter().scan(eicar)).toMatchObject({ clean: false });
    expect(await new SignatureScannerAdapter().scan(Buffer.from('ok'))).toEqual({ clean: true });
  });

  const clamd = async (
    reply: string,
    run: (port: number, received: () => Buffer) => Promise<void>,
  ) => {
    const chunks: Buffer[] = [];
    const s = createServer((c) => {
      c.on('data', (d) => {
        chunks.push(d);
        if (d.subarray(-4).equals(Buffer.alloc(4))) c.end(reply);
      });
    });
    await new Promise<void>((r) => s.listen(0, r));
    await run((s.address() as any).port, () => Buffer.concat(chunks));
    await new Promise((r) => s.close(r));
  };

  it('speaks INSTREAM to clamd', async () => {
    await clamd('stream: OK\0', async (port, received) => {
      const content = Buffer.alloc(150_000, 1);
      expect(await new ClamAvScannerAdapter('localhost', port).scan(content)).toEqual({
        clean: true,
      });
      expect(received().length).toBe('zINSTREAM\0'.length + 150_000 + 3 * 4 + 4);
    });
    await clamd('stream: Win.Test FOUND\0', async (port) => {
      expect(await new ClamAvScannerAdapter('localhost', port).scan(Buffer.from('x'))).toEqual({
        clean: false,
        signature: 'Win.Test',
      });
    });
    await clamd('INSTREAM size limit exceeded', async (port) => {
      await expect(
        new ClamAvScannerAdapter('localhost', port).scan(Buffer.from('x')),
      ).rejects.toThrow('Unexpected ClamAV reply');
    });
  });

  it('fails rather than passes when clamd is unreachable', async () => {
    await expect(new ClamAvScannerAdapter('localhost', 1).scan(Buffer.from('x'))).rejects.toThrow();
  });
});

describe('directory adapters', () => {
  it('upserts Salesforce contacts, reusing the token', async () => {
    let tokens = 0;
    server.use(
      http.post('https://x.my.salesforce.com/services/oauth2/token', () => {
        tokens += 1;
        return HttpResponse.json({ access_token: 't', expires_in: 600 });
      }),
      http.patch(
        'https://x.my.salesforce.com/services/data/v62.0/sobjects/Contact/VetOS_Id__c/:id',
        async ({ request, params }) => {
          const body: any = await request.json();
          return params['id'] === 'new'
            ? HttpResponse.json({ id: `sf-${body.LastName}` }, { status: 201 })
            : new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const crm = new SalesforceCrmAdapter('https://x.my.salesforce.com', 'id', 'secret');
    expect(await crm.upsertContact({ externalId: 'new', name: 'Kim Vale', clinic: 'Bondi' })).toBe(
      'sf-Vale',
    );
    expect(await crm.upsertContact({ externalId: 'old', name: 'Cher', clinic: 'Bondi' })).toBe(
      'old',
    );
    expect(tokens).toBe(1);
  });

  it('provisions and blocks Auth0 users', async () => {
    const seen: any[] = [];
    server.use(
      http.post('https://t.auth0.com/oauth/token', () => HttpResponse.json({ access_token: 't' })),
      http.post('https://t.auth0.com/api/v2/users', async ({ request }) => {
        seen.push(await request.json());
        return HttpResponse.json({ user_id: 'auth0|1' }, { status: 201 });
      }),
      http.patch('https://t.auth0.com/api/v2/users/:id', async ({ request }) => {
        seen.push(await request.json());
        return HttpResponse.json({});
      }),
    );
    const a = new Auth0IdentityAdapter('https://t.auth0.com', 'id', 'secret');
    expect(
      await a.provision({ email: 'a@b.c', name: 'A', role: 'vet', tenantId: 't', orgId: 'o' }),
    ).toBe('auth0|1');
    await a.deactivate('auth0|1');
    expect(seen).toEqual([
      expect.objectContaining({ app_metadata: { role: 'vet', tenant_id: 't', org_id: 'o' } }),
      { blocked: true },
    ]);
    const none = new UnmanagedIdentityAdapter();
    expect(await none.provision()).toBeNull();
    await none.deactivate();
  });
});

describe('config', () => {
  const base = {
    DATABASE_URL: 'x',
    PRIVILEGED_DATABASE_URL: 'x',
    REDIS_URL: 'x',
    FIELD_ENCRYPTION_KEY: 'x',
    FILE_SIGNING_SECRET: 'x'.repeat(16),
    OIDC_ISSUER: 'http://i',
    OIDC_AUDIENCE: 'a',
    API_PUBLIC_URL: 'http://a',
    WEB_URL: 'http://w',
    PORTAL_URL: 'http://p',
  };
  it('accepts development defaults and lists every problem at once', () => {
    expect(loadConfig(base)).toMatchObject({ PORT: 4000, PAYMENTS_PROVIDER: 'fake' });
    expect(() => loadConfig({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
    expect(() => loadConfig({ ...base, EMAIL_PROVIDER: 'sendgrid', SENDGRID_API_KEY: '' })).toThrow(
      'SENDGRID_API_KEY',
    );
  });
  it('refuses development adapters and plain-http identity in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(
      /PAYMENTS_PROVIDER[\s\S]*OIDC_ISSUER/,
    );
  });
});

describe('limits and caching', () => {
  it('measures fragments and survives cycles', () => {
    expect(measure(parse('{ a { ...F } } fragment F on X { b { c } ... on X { d } }'))).toEqual({
      depth: 3,
      fields: 4,
    });
    expect(measure(parse('{ ...F } fragment F on X { a ...F }')).fields).toBe(1);
    expect(measure(parse('{ ...Missing }'))).toEqual({ depth: 0, fields: 0 });
    const schema = buildSchema('type Query { a: Query b: Int }');
    expect(
      validate(schema, parse('{ a { a { b } } }'), [
        operationLimits({ maxDepth: 2, maxFields: 1 }),
      ]),
    ).toHaveLength(2);
  });

  it('limits per window and fails open', async () => {
    let n = 0;
    const redis = { incr: vi.fn(async () => (n += 1)), pexpire: vi.fn(async () => 1) };
    const limiter = new RedisRateLimiter(redis as never, 2, 1000);
    expect([await limiter.allow('a'), await limiter.allow('a'), await limiter.allow('a')]).toEqual([
      true,
      true,
      false,
    ]);
    redis.incr.mockRejectedValueOnce(new Error('down'));
    expect(await limiter.allow('a')).toBe(true);
  });

  it('caches, and computes when Redis is down', async () => {
    const store = new Map<string, string>();
    const redis = {
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      set: vi.fn(async (k: string, v: string) => {
        store.set(k, v);
        return 'OK' as const;
      }),
    };
    const compute = vi.fn(async () => ({ v: 1 }));
    await cached(redis as never, 'k', 1, compute);
    expect(await cached(redis as never, 'k', 1, compute)).toEqual({ v: 1 });
    expect(compute).toHaveBeenCalledTimes(1);
    redis.get.mockRejectedValueOnce(new Error('down'));
    expect(await cached(redis as never, 'k', 1, compute)).toEqual({ v: 1 });
    redis.set.mockRejectedValueOnce(new Error('down'));
    expect(await cached(redis as never, 'k2', 1, compute)).toEqual({ v: 1 });
  });

  it('parses JSON literals', () => {
    const value = (src: string) =>
      (parse(`{ f(v: ${src}) }`) as any).definitions[0].selectionSet.selections[0].arguments[0]
        .value;
    expect(JsonScalar.parseLiteral(value('{ a: [1, 2.5, "x", true, null] }'))).toEqual({
      a: [1, 2.5, 'x', true, null],
    });
    expect([JsonScalar.serialize(1), JsonScalar.parseValue('a')]).toEqual([1, 'a']);
  });
});
