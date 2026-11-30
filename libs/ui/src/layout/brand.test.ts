import { describe, expect, it } from 'vitest';
import { brandStyles, contrastRatio, ensureContrast } from './brand';

describe('clinic branding', () => {
  it('matches known contrast values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBe(21);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 1);
  });

  it.each(['#ffff00', '#ffffff', '#000000', '#0f6b5c', '#ff00aa', '#7fdbff'])(
    'keeps %s readable in both themes',
    (hex) => {
      expect(contrastRatio(ensureContrast(hex, '#ffffff', 5), '#ffffff')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(ensureContrast(hex, '#0e2119', 6), '#0e2119')).toBeGreaterThanOrEqual(
        4.5,
      );
      const css = brandStyles(hex)!;
      const dark = /\[data-theme='dark'\]\{--brand:(#\w{6}).*--on-brand:(#\w{6})/.exec(css)!;
      expect(contrastRatio(dark[1]!, dark[2]!)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('refuses anything that is not a colour, so it can never inject CSS', () => {
    expect(brandStyles('red;}body{display:none')).toBeNull();
    expect(brandStyles('#0f6b5c}*{')).toBeNull();
    expect(brandStyles(null)).toBeNull();
    expect(brandStyles('#0F3D2E')).toBeNull();
  });
});
