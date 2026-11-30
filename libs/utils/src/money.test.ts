import { describe, expect, it } from 'vitest';
import { applyRate, formatMoney, invoiceTotals, parseMoney, splitEvenly } from './money';

describe('money', () => {
  it('formats cents as AUD', () => expect(formatMoney(123456)).toBe('$1,234.56'));

  it.each([
    ['12', 1200],
    ['$1,234.5', 123450],
    ['0.07', 7],
  ])('parses %s', (input, cents) => expect(parseMoney(input)).toBe(cents));

  it.each(['', '-1', '1.234', 'abc', '1e5', '99999999999999999'])('rejects %s', (input) =>
    expect(parseMoney(input)).toBeNull(),
  );

  it('rounds half away from zero in both directions', () => {
    expect(applyRate(5, 1000)).toBe(1);
    expect(applyRate(-5, 1000)).toBe(-1);
  });

  it('rounds tax per line so lines reconcile with the total', () => {
    const lines = [
      { quantity: 1, unitPriceCents: 333, taxRateBp: 1000 },
      { quantity: 2.5, unitPriceCents: 199, taxRateBp: 1000 },
      { quantity: 1, unitPriceCents: 500, taxRateBp: 0 },
    ];
    expect(invoiceTotals(lines)).toEqual({ subtotalCents: 1331, taxCents: 83, totalCents: 1414 });
  });

  it('splits without losing a cent', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(0, 2)).toEqual([0, 0]);
    expect(() => splitEvenly(10, 0)).toThrow(RangeError);
  });
});
