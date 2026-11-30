import { expect, test } from '@playwright/test';
import { PORTAL, WEB, expectAccessible, signIn } from './helpers';

test.describe('access control', () => {
  test('sends anonymous visitors to sign in and back again', async ({ page }) => {
    await page.goto(`${WEB}/patients`);
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fpatients/);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: /Grace Pham/ }).click();
    await expect(page).toHaveURL(`${WEB}/patients`);
  });

  test('refuses pages outside the role, and other clinics’ records', async ({ page }) => {
    await signIn(page, WEB, 'Dr James');
    expect((await page.goto(`${WEB}/billing`))?.status()).toBe(403);
    await page.goto(`${WEB}/patients/52000000-0000-4000-8000-000000000001`);
    await expect(page.getByText('We could not find that')).toBeVisible();
  });

  test('keeps pet owners out of the clinic dashboard', async ({ page }) => {
    await signIn(page, PORTAL, 'David Marsh');
    expect((await page.goto(`${PORTAL}/pets/51000000-0000-4000-8000-000000000003`))?.ok()).toBe(
      true,
    );
    await expect(page.getByText('We could not find that')).toBeVisible();
  });

  test('cookies are HttpOnly and Strict, and scripts cannot read a token', async ({
    page,
    context,
  }) => {
    await signIn(page, WEB, 'Sarah Lindqvist');
    const cookies = await context.cookies(WEB);
    const access = cookies.find((c) => c.name.endsWith('_at'));
    expect(access).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    expect(await page.evaluate(() => document.cookie)).not.toContain('_at=');
    const r = await page.request.post(`${WEB}/api/graphql`, { data: { query: '{ me { id } }' } });
    expect(r.status()).toBe(403);
  });

  test('signs out everywhere it should', async ({ page }) => {
    await signIn(page, WEB, 'Mia Duarte');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.goto(`${WEB}/patients`);
    await expect(page).toHaveURL(/\/login/);
  });

  test('switches a group admin between the group and one clinic', async ({ page }) => {
    await signIn(page, WEB, 'Michelle');
    await expect(page.getByRole('heading', { name: 'Group dashboard' })).toBeVisible();
    await page.getByLabel('Clinic', { exact: true }).selectOption({ label: 'Fremantle Paws' });
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
    await page.getByRole('link', { name: 'Patients' }).click();
    await expect(page.getByRole('link', { name: 'Juniper' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Biscuit' })).toHaveCount(0);
  });
});

const WEB_PAGES = [
  '/',
  '/?stage=due',
  '/queue',
  '/calendar',
  '/calendar?view=month',
  '/patients',
  '/patients/51000000-0000-4000-8000-000000000001',
  '/billing',
  '/reports',
  '/roster',
  '/messages',
  '/settings',
  '/settings?tab=hours',
  '/settings?tab=rules',
  '/settings/staff',
  '/settings/prices',
  '/settings/audit',
  '/settings/jobs',
  '/settings/notifications',
];
const PUBLIC_PAGES = ['/', '/for-clinics', '/c/bondi-harbour', '/c/fremantle-paws', '/login'];
const PORTAL_PAGES = [
  '/home',
  '/book',
  '/pets',
  '/pets/51000000-0000-4000-8000-000000000001',
  '/appointments',
  '/invoices',
  '/messages',
  '/profile',
];

for (const theme of ['light', 'dark'] as const) {
  test.describe(`accessibility, ${theme}`, () => {
    // Light is the default whatever the device uses, so dark has to be chosen.
    test.use({ colorScheme: 'dark' });
    test.beforeEach(async ({ page }) => {
      if (theme === 'dark')
        await page.addInitScript(() => localStorage.setItem('vetos-theme', 'dark'));
    });
    test.afterEach(async ({ page }) => {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    });
    test('clinic dashboard', async ({ page }) => {
      test.setTimeout(180_000);
      await signIn(page, WEB, 'Sarah Lindqvist');
      for (const path of WEB_PAGES) {
        await test.step(path, async () => {
          await page.goto(WEB + path);
          await page.waitForLoadState('networkidle');
          await expectAccessible(page);
        });
      }
      await page.goto(`${WEB}/calendar?new=1`);
      await expect(page.getByRole('dialog', { name: 'New appointment' })).toBeVisible();
      await expectAccessible(page);
    });

    test('group dashboard', async ({ page }) => {
      await signIn(page, WEB, 'Michelle');
      for (const path of ['/group', '/group/clinics', '/group/policies']) {
        await page.goto(WEB + path);
        await page.waitForLoadState('networkidle');
        await expectAccessible(page);
      }
    });

    test('visit notes', async ({ page }) => {
      await signIn(page, WEB, 'Dr James');
      await page.goto(`${WEB}/patients/51000000-0000-4000-8000-000000000001/visit`);
      await expect(page.getByLabel('Clinical notes')).toBeVisible();
      await expectAccessible(page);
    });

    test('portal', async ({ page }) => {
      test.setTimeout(120_000);
      for (const path of PUBLIC_PAGES) {
        await page.goto(PORTAL + path);
        await expectAccessible(page);
      }
      await signIn(page, PORTAL, 'David Marsh');
      for (const path of PORTAL_PAGES) {
        await test.step(path, async () => {
          await page.goto(PORTAL + path);
          await page.waitForLoadState('networkidle');
          await expectAccessible(page);
        });
      }
    });
  });
}

test.describe('responsive layout', () => {
  for (const width of [320, 768, 1440, 2560]) {
    test(`no sideways scrolling at ${width}px`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 900 });
      const check = async (base: string, paths: string[]) => {
        for (const path of paths) {
          await page.goto(base + path);
          await page.waitForLoadState('networkidle');
          expect([
            path,
            await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
          ]).toEqual([path, 0]);
        }
      };
      await check(PORTAL, PUBLIC_PAGES);
      await signIn(page, WEB, 'Sarah Lindqvist');
      await check(WEB, WEB_PAGES);
      await signIn(page, PORTAL, 'David Marsh');
      await check(PORTAL, PORTAL_PAGES);
    });
  }
});
