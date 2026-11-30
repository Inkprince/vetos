import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { canTransition, invoiceStatusFor, nextStatuses, titleCase } from './domain';
import { AppError } from './errors';
import { buildConnection, decodeCursor, encodeCursor, resolvePage } from './pagination';
import { DEFAULT_SETTINGS, resolveSettings, settingSource } from './settings';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe('csv', () => {
  it('quotes, escapes and neutralises formulas', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          ['x,"y"', '=SUM(A1)'],
          [-5, null],
        ],
      ),
    ).toBe('a,b\r\n"x,""y""",\'=SUM(A1)\r\n-5,\r\n');
  });
});

describe('appointment transitions', () => {
  it('allows the normal visit and rejects shortcuts', () => {
    expect(canTransition('scheduled', 'checked_in')).toBe(true);
    expect(canTransition('scheduled', 'completed')).toBe(false);
    expect(nextStatuses('completed')).toEqual([]);
    expect(titleCase('no_show')).toBe('No show');
  });
});

describe('invoiceStatusFor', () => {
  const base = { totalCents: 100, paidCents: 0, dueDate: '2026-11-30', today: '2026-11-30' };
  it('derives status from the ledger', () => {
    expect(invoiceStatusFor(base)).toBe('issued');
    expect(invoiceStatusFor({ ...base, paidCents: 40 })).toBe('partially_paid');
    expect(invoiceStatusFor({ ...base, today: '2026-12-01' })).toBe('overdue');
    expect(invoiceStatusFor({ ...base, paidCents: 100, today: '2027-01-01' })).toBe('paid');
  });
});

describe('settings cascade', () => {
  it('applies default, group and clinic in order', () => {
    const s = resolveSettings({ values: { slotMinutes: 20, taxRateBp: 500 } }, { slotMinutes: 15 });
    expect([s.slotMinutes, s.taxRateBp, s.currency]).toEqual([15, 500, 'AUD']);
  });

  it('ignores overrides of locked or unknown keys', () => {
    const tenant = { slotMinutes: 15, bogus: 1 } as Partial<typeof DEFAULT_SETTINGS>;
    const s = resolveSettings({ values: { slotMinutes: 20 }, locked: ['slotMinutes'] }, tenant);
    expect(s.slotMinutes).toBe(20);
    expect(s).not.toHaveProperty('bogus');
    expect(resolveSettings(null, null)).toEqual(DEFAULT_SETTINGS);
  });

  it('reports where a value came from', () => {
    const group = { values: { slotMinutes: 20 }, locked: ['slotMinutes' as const] };
    expect(settingSource('slotMinutes', group, { slotMinutes: 5 })).toBe('group');
    expect(settingSource('taxRateBp', group, { taxRateBp: 5 })).toBe('clinic');
    expect(settingSource('currency', group, {})).toBe('default');
  });
});

describe('errors', () => {
  it('carries a code and field errors', () => {
    expect(AppError.validation('Bad', 'name').validationErrors).toEqual([
      { field: 'name', message: 'Bad' },
    ]);
    expect(AppError.validation([]).message).toBe('Invalid input.');
    expect(AppError.notFound('Pet').message).toBe('Pet was not found.');
    expect([AppError.forbidden().code, AppError.unauthenticated().code]).toEqual([
      'FORBIDDEN',
      'UNAUTHENTICATED',
    ]);
  });
});

describe('pagination', () => {
  const rows = [1, 2, 3].map((n) => ({ id: id(n), sort: `s${n}` }));
  const key = (r: { id: string; sort: string }) => ({ id: r.id, sort: r.sort });

  it('round-trips cursors and rejects forgeries', () => {
    expect(decodeCursor(encodeCursor({ sort: 'é', id: id(1) }))).toEqual({ sort: 'é', id: id(1) });
    const bad = Buffer.from('["a","not-a-uuid"]').toString('base64url');
    expect(() => decodeCursor(bad)).toThrow(AppError);
    expect(() => decodeCursor('%%%')).toThrow(AppError);
  });

  it('pages forward', () => {
    const c = buildConnection(rows, resolvePage({ first: 2 }), 3, key);
    expect(c.edges.map((e) => e.node.sort)).toEqual(['s1', 's2']);
    expect(c.pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
  });

  it('pages backward in display order', () => {
    const before = encodeCursor({ sort: 's4', id: id(4) });
    const c = buildConnection([...rows].reverse(), resolvePage({ last: 2, before }), 4, key);
    expect(c.edges.map((e) => e.node.sort)).toEqual(['s2', 's3']);
    expect(c.pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: true });
  });

  it('handles empty results and bad sizes', () => {
    expect(buildConnection([], resolvePage(), 0, key).pageInfo.endCursor).toBeNull();
    expect(() => resolvePage({ first: 1, last: 1 })).toThrow(AppError);
    expect(() => resolvePage({ first: 101 })).toThrow(AppError);
    expect(() => resolvePage({ last: 0 })).toThrow(AppError);
  });
});
