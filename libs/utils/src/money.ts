/** Money is always integer minor units (cents). Floats never touch a balance. */

export function formatMoney(cents: number, currency = 'AUD', locale = 'en-AU'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/** Parses "1,234.50" or "$12" into cents. Returns null for anything that is not a valid amount. */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Rounds half away from zero to whole cents. Rates are basis points: 1000 = 10%. */
export function applyRate(cents: number, basisPoints: number): number {
  const raw = (Math.abs(cents) * basisPoints) / 10_000;
  return Math.sign(cents) * Math.round(raw);
}

export interface LineInput {
  quantity: number;
  unitPriceCents: number;
  taxRateBp: number;
}

export interface InvoiceTotals {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

export const lineSubtotal = (line: LineInput): number =>
  Math.round(line.quantity * line.unitPriceCents);

/** Tax is rounded per line so the printed lines always add up to the printed total. */
export function invoiceTotals(lines: readonly LineInput[]): InvoiceTotals {
  let subtotalCents = 0;
  let taxCents = 0;
  for (const line of lines) {
    const subtotal = lineSubtotal(line);
    subtotalCents += subtotal;
    taxCents += applyRate(subtotal, line.taxRateBp);
  }
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}

/** Splits an amount into n parts that sum exactly; earlier parts absorb the remainder. */
export function splitEvenly(totalCents: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError('parts must be >= 1');
  const base = Math.floor(totalCents / parts);
  const remainder = totalCents - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}
