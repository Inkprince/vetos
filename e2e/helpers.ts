import { type Page, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export const WEB = process.env['WEB_URL'] ?? 'http://localhost:3000';
export const PORTAL = process.env['PORTAL_URL'] ?? 'http://localhost:3001';

export async function signIn(page: Page, base: string, name: string): Promise<void> {
  await page.goto(`${base}/login`);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.origin === base && !u.pathname.startsWith('/api'));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** WCAG 2.1 A and AA, including colour contrast. */
export async function expectAccessible(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        // Motion tied to scrolling is finished only at the end of the page.
        .filter((a) => a.timeline === document.timeline)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    violations.map(
      (v) =>
        `${v.id}: ${v.nodes
          .slice(0, 4)
          .map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`)
          .join(' | ')}`,
    ),
  ).toEqual([]);
}
