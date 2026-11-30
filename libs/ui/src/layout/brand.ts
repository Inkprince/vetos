const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb): string =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export const luminance = (hex: string): number => {
  const [r, g, b] = toRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

export const contrastRatio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** Moves a colour toward black or white until it reads at WCAG AA against `background`. */
export function ensureContrast(hex: string, background: string, ratio = 4.5): string {
  const towards = luminance(background) > 0.4 ? 0 : 255;
  let rgb = toRgb(hex);
  for (let i = 0; i < 40 && contrastRatio(toHex(rgb), background) < ratio; i += 1) {
    rgb = rgb.map((v) => v + (towards - v) * 0.08) as Rgb;
  }
  return toHex(rgb);
}

/** The house colour. A clinic that keeps it gets the hand-tuned theme, lime accents included. */
export const DEFAULT_BRAND = '#0f3d2e';

/**
 * A clinic picks one colour. Every shade is derived from it and corrected, so no choice of brand can
 * make text unreadable in either theme. Returns null for anything that is not a colour.
 */
export function brandStyles(hex: string | null | undefined): string | null {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex) || hex.toLowerCase() === DEFAULT_BRAND) return null;
  const light = ensureContrast(hex, '#ffffff', 5);
  const dark = ensureContrast(hex, '#0e2119', 6);
  const onDark = contrastRatio(dark, '#0c1c15') >= 4.5 ? '#0c1c15' : '#ffffff';
  return [
    `:root{--brand:${light};--brand-strong:color-mix(in srgb,${light} 80%,#000);--brand-soft:color-mix(in srgb,${light} 12%,#fff);--brand-ink:color-mix(in srgb,${light} 80%,#000);--on-brand:#ffffff}`,
    `[data-theme='dark']{--brand:${dark};--brand-strong:color-mix(in srgb,${dark} 80%,#fff);--brand-soft:color-mix(in srgb,${dark} 18%,#0e2119);--brand-ink:color-mix(in srgb,${dark} 70%,#fff);--on-brand:${onDark}}`,
  ].join('');
}
