import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CircuitBreaker,
  CircuitOpenError,
  FieldCipher,
  JsonLogger,
  hmacSign,
  hmacVerify,
  logContext,
  redact,
} from './index';

describe('FieldCipher', () => {
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));

  it('round-trips and never repeats ciphertext', () => {
    const a = cipher.encrypt('+61 400 000 000');
    expect(cipher.decrypt(a)).toBe('+61 400 000 000');
    expect(cipher.encrypt('+61 400 000 000')).not.toBe(a);
    expect(cipher.decrypt(cipher.encrypt(''))).toBe('');
  });

  it('detects tampering, wrong keys and unknown versions', () => {
    const parts = cipher.encrypt('secret').split(':');
    const tampered = [...parts.slice(0, 3), Buffer.from('zzzzzz').toString('base64')].join(':');
    expect(() => cipher.decrypt(tampered)).toThrow();
    const other = new FieldCipher(randomBytes(32).toString('base64'));
    expect(() => other.decrypt(parts.join(':'))).toThrow();
    expect(() => cipher.decrypt('v9:a:b:c')).toThrow('Unrecognised');
  });

  it('blind index ignores case and padding', () => {
    expect(cipher.blindIndex(' A@B.com ')).toBe(cipher.blindIndex('a@b.com'));
    expect(cipher.blindIndex('a@b.com')).not.toBe(cipher.blindIndex('c@b.com'));
  });

  it('passes nulls through and validates the key', () => {
    expect([cipher.encryptNullable(null), cipher.decryptNullable(undefined)]).toEqual([null, null]);
    expect(cipher.decryptNullable(cipher.encryptNullable('x'))).toBe('x');
    expect(() => new FieldCipher('short')).toThrow('32 bytes');
  });
});

describe('hmac', () => {
  it('verifies only the exact signature', () => {
    const s = hmacSign('k', 'payload');
    expect(hmacVerify('k', 'payload', s)).toBe(true);
    expect(hmacVerify('k', 'other', s)).toBe(false);
    expect(hmacVerify('k', 'payload', 'x')).toBe(false);
  });
});

describe('redact', () => {
  it('redacts by key and by shape', () => {
    expect(
      redact({
        userEmail: 'a@b.com',
        nested: [{ msg: 'mail a@b.com or +61 400 111 222' }],
        jwt: 'eyJabc.def.ghi',
        n: 1,
        when: new Date(0),
      }),
    ).toEqual({
      userEmail: '[redacted]',
      nested: [{ msg: 'mail [email] or [phone]' }],
      jwt: '[token]',
      n: 1,
      when: '1970-01-01T00:00:00.000Z',
    });
  });

  it('handles errors and runaway depth', () => {
    expect(redact(new Error('bad a@b.com'))).toMatchObject({ message: 'bad [email]' });
    const loop: Record<string, unknown> = {};
    loop['self'] = loop;
    expect(JSON.stringify(redact(loop))).toContain('[truncated]');
  });
});

describe('JsonLogger', () => {
  it('includes correlation fields and honours the level', () => {
    const write = vi.fn();
    const log = new JsonLogger({ service: 'api', level: 'warn', write });
    logContext.run({ requestId: 'r1', tenantId: 't1', userId: 'u1' }, () => {
      log.debug('a');
      log.info('b');
      log.warn('c', { phone: '123' });
      log.error('d');
    });
    expect(write).toHaveBeenCalledTimes(2);
    expect(JSON.parse(write.mock.calls[0]![0])).toMatchObject({
      level: 'warn',
      service: 'api',
      requestId: 'r1',
      tenantId: 't1',
      userId: 'u1',
      action: 'c',
      phone: '[redacted]',
    });
  });
});

describe('CircuitBreaker', () => {
  it('opens after the threshold, then probes once and closes', async () => {
    let now = 0;
    const cb = new CircuitBreaker({
      name: 'sms',
      failureThreshold: 2,
      resetMs: 100,
      now: () => now,
    });
    const fail = () => Promise.reject(new Error('down'));
    await expect(cb.run(fail)).rejects.toThrow('down');
    await expect(cb.run(fail)).rejects.toThrow('down');
    await expect(cb.run(async () => 1)).rejects.toBeInstanceOf(CircuitOpenError);

    now = 100;
    let release: (v: number) => void = () => undefined;
    const probe = cb.run(() => new Promise<number>((r) => (release = r)));
    await expect(cb.run(async () => 2)).rejects.toBeInstanceOf(CircuitOpenError);
    release(1);
    await expect(probe).resolves.toBe(1);
    expect(cb.state).toBe('closed');
  });

  it('reopens when the probe fails', async () => {
    let now = 0;
    const cb = new CircuitBreaker({ name: 'x', failureThreshold: 1, resetMs: 10, now: () => now });
    const fail = () => Promise.reject(new Error('down'));
    await expect(cb.run(fail)).rejects.toThrow('down');
    now = 10;
    await expect(cb.run(fail)).rejects.toThrow('down');
    expect(cb.state).toBe('open');
  });
});
