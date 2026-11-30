import { expect, test } from '@playwright/test';
import { PORTAL, WEB, signIn } from './helpers';

test('an owner books, the vet completes the visit, and the owner pays', async ({ browser }) => {
  // Unique, so a retry against the same database does not find the last run's visit.
  const summary = `Ear drops twice a day for a week (${Date.now()}).`;
  const owner = await (await browser.newContext()).newPage();
  await signIn(owner, PORTAL, 'David Marsh');
  await owner.goto(`${PORTAL}/book`);
  await owner.getByLabel('Who is coming in?').selectOption({ label: 'Waffles' });
  await owner.getByLabel('Vet', { exact: true }).selectOption({ label: 'Dr James Whitlock' });
  await owner.getByLabel(/Anything the vet should know/).fill('End-to-end check');
  const times = owner.getByRole('button', { name: /^\d{1,2}:\d{2} [ap]m$/ });
  const nextDay = owner.getByRole('button', { name: 'Try the next day' });
  for (let i = 0; i < 7; i += 1) {
    await expect(times.first().or(nextDay)).toBeVisible();
    if (await times.first().isVisible()) break;
    await nextDay.click();
  }
  const date = await owner.getByLabel('Date').inputValue();
  const time = (await times.last().textContent()) ?? '';
  await times.last().click();
  await owner.getByRole('button', { name: /^Book / }).click();
  await expect(owner.getByRole('heading', { name: 'You are booked in' })).toBeVisible();

  const vet = await (await browser.newContext()).newPage();
  await signIn(vet, WEB, 'Dr James');
  await vet.goto(`${WEB}/calendar?view=day&date=${date}`);
  await vet.getByRole('button', { name: new RegExp(`^${time} Waffles`) }).click();
  const panel = vet.getByRole('dialog', { name: 'Waffles' });
  await expect(panel.getByText('End-to-end check')).toBeVisible();
  await expect(panel.getByText('Booked online')).toBeVisible();
  await panel.getByRole('button', { name: 'Check in' }).click();
  await panel.getByRole('button', { name: 'Start visit' }).click();
  await panel.getByRole('link', { name: 'Write notes' }).click();

  await vet.getByLabel(/Use a template/).selectOption({ label: 'Otitis externa' });
  await expect(vet.getByLabel('Diagnosis')).toHaveValue('Otitis externa');
  await vet.getByLabel(/Summary for the owner/).fill(summary);
  await vet.getByRole('button', { name: 'Save visit notes' }).click();
  await expect(vet.getByText('Visit notes saved.')).toBeVisible();

  await vet.goto(`${WEB}/calendar?view=day&date=${date}`);
  await vet.getByRole('button', { name: new RegExp(`^${time} Waffles`) }).click();
  await vet.getByRole('dialog').getByRole('button', { name: 'Finish visit' }).click();
  await expect(vet.getByRole('dialog').getByText('Completed')).toBeVisible();

  // The worker creates the invoice; the owner only has to look.
  await expect(async () => {
    await owner.goto(`${PORTAL}/invoices`);
    await expect(owner.getByText('$100.65').first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await owner
    .getByRole('listitem')
    .filter({ hasText: '$100.65' })
    .getByRole('link')
    .first()
    .click();
  await expect(owner.getByText('Ear flush')).toBeVisible();
  await owner.getByRole('button', { name: 'Pay $100.65' }).click();
  await owner.getByRole('button', { name: 'Pay now' }).click();
  await expect(owner.getByText('Paid, thank you')).toBeVisible({ timeout: 15_000 });

  await owner.goto(`${PORTAL}/appointments`);
  await expect(owner.getByText(summary)).toBeVisible();
});

test('a new pet owner can sign up, add a pet and reach booking', async ({ page }) => {
  await page.goto(`${PORTAL}/c/bondi-harbour`);
  await page.getByRole('link', { name: 'I am new here' }).click();
  await page.getByLabel('Name').fill('Nina Newcomer');
  await page.getByLabel('Email').fill(`nina${Date.now()}@example.com`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Add your pet first')).toBeVisible();
  await page.getByRole('link', { name: 'Add a pet' }).click();
  await page.getByLabel('Name').fill('Fig');
  await page.getByLabel('Species').selectOption('rabbit');
  await page.getByRole('button', { name: 'Add pet' }).click();
  await expect(page.getByLabel('Who is coming in?')).toHaveValue(/.+/);
});

test('staff can upload a file and open it once it has been scanned', async ({ page }) => {
  await signIn(page, WEB, 'Noah Tran');
  await page.goto(`${WEB}/patients/51000000-0000-4000-8000-000000000001?tab=files`);
  await page.getByLabel('File to upload').setInputFiles({
    name: 'referral.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\nhello'),
  });
  const link = page.getByRole('link', { name: 'referral.pdf' }).first();
  await expect(link).toBeVisible({ timeout: 20_000 });
  const download = page.waitForEvent('download');
  await link.click();
  expect((await download).suggestedFilename()).toBe('referral.pdf');
});

test('moving an appointment by drag keeps its length', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1300 });
  await signIn(page, WEB, 'Grace Pham');
  await page.goto(`${WEB}/calendar?view=week`);
  const card = page.locator('[draggable="true"]').first();
  await expect(card).toBeVisible();
  const label = /^\S+\s[ap]m\s(\w+)/.exec((await card.textContent()) ?? '')?.[1] ?? '';
  const from = await card.boundingBox();
  // A Sunday slot that nothing overlaps, so the test can run again on the same database.
  const taken = await page
    .locator('[draggable="true"]')
    .evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().toJSON() as DOMRect));
  let slot = '';
  let to: Awaited<ReturnType<typeof card.boundingBox>> = null;
  for (const button of await page.getByRole('button', { name: /^Book Sun at \d+:00/i }).all()) {
    const box = await button.boundingBox();
    if (!box || !from || box.y + box.height < 250) continue;
    const overlaps = taken.some(
      (t) =>
        t.left < box.x + box.width &&
        t.right > box.x &&
        t.top < box.y + from.height + 4 &&
        t.bottom > box.y - 4,
    );
    if (overlaps) continue;
    slot = /at (\S+)/.exec((await button.getAttribute('aria-label')) ?? '')?.[1] ?? '';
    to = box;
    break;
  }
  if (!from || !to) throw new Error('The calendar is not on screen');
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + 12, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText(/Appointment moved/)).toBeVisible();
  const moved = page
    .getByRole('button', { name: new RegExp(`^${slot}\\s[ap]m\\s${label}`) })
    .last();
  await expect(moved).toBeVisible();
  expect((await moved.boundingBox())?.height).toBe(from.height);
});
