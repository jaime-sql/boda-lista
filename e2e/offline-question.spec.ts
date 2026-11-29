import { expect, test } from '@playwright/test';
import { waitForServiceWorker } from './sw';

test('offline: second question short-circuits and banner stays offline', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lucía');

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/version.json' || url.origin !== 'http://127.0.0.1:4173') {
      return route.abort('internetdisconnected');
    }
    return route.continue();
  });
  await context.setOffline(true);

  const first = Date.now();
  await page.getByLabel('Your question').fill('hola');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/This phone has no assistant/)).toBeVisible({ timeout: 4000 });
  expect(Date.now() - first).toBeLessThan(4000);

  await page.getByLabel('Your question').fill('dress code?');
  const second = Date.now();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/This phone has no assistant/)).toHaveCount(2, { timeout: 500 });
  expect(Date.now() - second).toBeLessThan(500);
  await expect(page.getByText('On your phone')).toHaveCount(0);
  await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible();

  const idleErrors = errors.length;
  await expect(page.getByText('No signal.')).toBeVisible();
  await page.waitForTimeout(10_000);
  expect(errors.length - idleErrors).toBeLessThanOrEqual(2);
  await expect(page.getByText('No signal.')).toBeVisible();
  await expect(page.getByText(/answer from the cloud/)).toHaveCount(0);

  await page.unroute('**/*');
  await context.setOffline(false);
  await expect(page.getByText('No signal.')).toHaveCount(0, { timeout: 25_000 });
});

test('banner clears within 7s after reconnect with the service worker active', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lucía');
  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByText('No signal.')).toBeVisible();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('No signal.')).toHaveCount(0, { timeout: 7_000 });
});

test('banner clears within about 2s after the network returns', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lucía');
  await context.setOffline(true);
  await expect(page.getByText('No signal.')).toBeVisible();
  const started = Date.now();
  await context.setOffline(false);
  await expect(page.getByText('No signal.')).toHaveCount(0, { timeout: 2_500 });
  expect(Date.now() - started).toBeLessThan(2_500);
});
