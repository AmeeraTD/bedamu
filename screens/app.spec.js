// Uses the app the way a person does. Run with: npm run test:screens
import { test, expect } from '@playwright/test';

// Any error on the page fails the test, even if the screen looks right.
let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', e => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click();

async function newEvent(page, name = 'Ella trip', people = 'Ameera, Saman') {
  await page.goto('/');
  await click(page, 'New event');
  await page.getByLabel('Event name').fill(name);
  await page.getByLabel('Who is in?').fill(people);
  await click(page, 'Create event');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function addExpense(page, what, amount) {
  await page.getByRole('button', { name: /^Add (the first )?expense$/ }).filter({ visible: true }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Amount in rupees').fill(amount);
  await form.getByLabel('What was it for?').fill(what);
  await form.getByRole('button', { name: 'Save expense' }).click();
  await expect(form).toBeHidden();
}

const payment = page => page.locator('tr', { hasText: 'Saman' }).filter({ hasText: 'Ameera' });

test('an event survives a refresh with the right amounts', async ({ page }) => {
  await newEvent(page);
  await addExpense(page, 'Hotel', '20,000');
  await expect(payment(page)).toContainText('Rs 10,000.00');
  await page.reload();
  await expect(payment(page)).toContainText('Rs 10,000.00');
});

test('a payment can be marked paid and undone', async ({ page }) => {
  await newEvent(page);
  await addExpense(page, 'Dinner', '3000');
  await payment(page).getByRole('button', { name: /^Mark paid/ }).click();
  await click(page, 'Save payment');
  await expect(page.getByText('Nobody owes anything.')).toBeVisible();
  await click(page, 'Undo');
  await click(page, 'Undo payment');
  await expect(payment(page)).toContainText('Rs 1,500.00');
});

test('a shared link is read-only and shows the same amounts', async ({ page, browser }) => {
  await newEvent(page);
  await addExpense(page, 'Van', '5000');
  await click(page, 'Share');
  const link = await page.getByLabel('Link', { exact: true }).inputValue();

  const friend = await (await browser.newContext()).newPage(); // a different person's browser
  await friend.goto(link);
  await expect(payment(friend)).toContainText('Rs 2,500.00');
  await expect(friend.getByText('Check with the organizer before you pay.')).toBeVisible();
  for (const name of [/Add expense/, /Mark paid/, /Delete event/, /Rename/]) await expect(friend.getByRole('button', { name })).toHaveCount(0);
  await friend.context().close();
});

test('a damaged link explains itself', async ({ page }) => {
  await page.goto('/#v=1abcdef');
  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
});

test('card and account numbers are refused', async ({ page }) => {
  await newEvent(page);
  await click(page, 'Rename event');
  await page.getByLabel('Event name').fill('Pay 4111 1111 1111 1111');
  await click(page, 'Save name');
  await expect(page.getByRole('alert')).toContainText('looks like a card');
});

test('deleting asks first, and Cancel keeps the event', async ({ page }) => {
  await newEvent(page);
  await click(page, 'Delete event');
  await expect(page.getByRole('heading', { name: 'Are you sure?' })).toBeVisible();
  await click(page, 'Cancel');
  await expect(page.getByRole('heading', { level: 1, name: 'Ella trip' })).toBeVisible();
  await click(page, 'Delete event');
  await click(page, 'Yes, delete');
  await expect(page.getByRole('heading', { name: /Share the costs/ })).toBeVisible();
});

test('a backup brings a deleted event back', async ({ page }) => {
  await newEvent(page);
  await addExpense(page, 'Tea', '400');
  await page.goto('/#/');
  const waiting = page.waitForEvent('download');
  await click(page, 'Download backup');
  const file = await (await waiting).path();
  if (await page.locator('a.event').count()) await page.locator('a.event').click(); // phones list events first
  await click(page, 'Delete event');
  await click(page, 'Yes, delete');
  await expect(page.getByRole('heading', { name: /Share the costs/ })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: await (await import('node:fs/promises')).readFile(file) });
  await expect(page.getByText('Ella trip').first()).toBeVisible();
});

test('names stay on one line and nothing runs off the screen', async ({ page }) => {
  await newEvent(page);
  await addExpense(page, 'Hotel', '250000');
  for (const name of ['Ameera', 'Saman']) {
    const lines = await payment(page).getByText(name, { exact: true }).evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
