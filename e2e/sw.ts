import type { Page } from '@playwright/test';

/** Waits until the precached shell's service worker controls this tab. */
export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker?.getRegistration();
    return Boolean(registration?.active && navigator.serviceWorker.controller);
  });
}
