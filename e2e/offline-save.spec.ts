import { expect, test, type Page } from '@playwright/test';

const parsed = {
  title: 'Vivir mi vida',
  artist: null,
  dedicated_to: 'Karla',
  message: 'she just got engaged',
};

const rsvpOnline = {
  attending: 'yes',
  party_size: 2,
  meal_restrictions: [],
  kids_count: 0,
  needs_ride: false,
  ambiguous: false,
  confidence: 0.9,
};

function askResult(text: string) {
  return {
    text,
    route: 'device' as const,
    fallbackReason: null,
    latencyMs: 8,
    inputChars: 20,
    outputChars: text.length,
    model: 'gemini-nano',
  };
}

async function blockNetwork(page: Page) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/version.json' || url.origin !== 'http://127.0.0.1:4173') {
      return route.abort('internetdisconnected');
    }
    return route.continue();
  });
}

test('offline dedication save closes the card within a second', async ({ page, context }) => {
  await page.addInitScript((payload) => {
    sessionStorage.setItem('boda-lista.dedication-mock', JSON.stringify(payload));
  }, { online: askResult(JSON.stringify(parsed)), offline: askResult(JSON.stringify(parsed)) });
  await page.goto('/');
  await page.getByRole('button', { name: 'Request a song' }).click();
  await page.getByLabel('Your request').fill('Play Vivir mi vida for my sister Karla, she just got engaged!');
  await page.getByRole('button', { name: 'Read request' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm the song' })).toBeVisible();

  await blockNetwork(page);
  await context.setOffline(true);
  const started = Date.now();
  await page.getByRole('button', { name: 'Save request' }).click();
  await expect(page.getByText('Saved, will send when back online')).toBeVisible({ timeout: 1000 });
  expect(Date.now() - started).toBeLessThan(1000);
  await expect(page.getByRole('heading', { name: 'Confirm the song' })).toHaveCount(0);
  await expect(page.getByText('Guardando…')).toHaveCount(0);
  await expect(page.getByLabel('Your request')).toHaveValue('');
});

test('offline RSVP submit and song save show the queued confirmation', async ({ page, context }) => {
  await page.addInitScript((fields) => {
    const result = {
      text: JSON.stringify(fields),
      route: 'device',
      fallbackReason: null,
      latencyMs: 8,
      inputChars: 24,
      outputChars: 40,
      model: 'gemini-nano',
    };
    sessionStorage.setItem('boda-lista.rsvp-mock', JSON.stringify({ online: result, offline: result }));
    sessionStorage.setItem(
      'boda-lista.song-mock',
      JSON.stringify({
        online: {
          text: JSON.stringify({
            title: 'Vivir mi vida',
            artist: 'Marc Anthony',
            energy: 'dance',
            ambiguous: false,
            confidence: 0.9,
          }),
          route: 'device',
          fallbackReason: null,
          latencyMs: 4,
          inputChars: 10,
          outputChars: 20,
          model: 'gemini-nano',
        },
        offline: {
          text: JSON.stringify({
            title: 'Vivir mi vida',
            artist: 'Marc Anthony',
            energy: 'dance',
            ambiguous: false,
            confidence: 0.9,
          }),
          route: 'device',
          fallbackReason: null,
          latencyMs: 4,
          inputChars: 10,
          outputChars: 20,
          model: 'gemini-nano',
        },
      }),
    );
  }, rsvpOnline);
  await page.goto('/rsvp?code=FAM1');
  await page.getByLabel('Reply').fill('Yes, two of us are coming.');
  await page.getByRole('button', { name: 'Read reply' }).click();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();

  await blockNetwork(page);
  await context.setOffline(true);
  const submitStarted = Date.now();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Reply saved, will send when back online')).toBeVisible({ timeout: 1000 });
  expect(Date.now() - submitStarted).toBeLessThan(1000);
  await expect(page.getByRole('heading', { name: 'Songs for the DJ' })).toBeVisible();
  await expect(page.getByText('Saving…')).toHaveCount(0);

  await page.getByLabel('Song 1').fill('Vivir mi vida - Marc Anthony');
  const songsStarted = Date.now();
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(page.getByText('Songs saved, will send when back online')).toBeVisible({ timeout: 1000 });
  expect(Date.now() - songsStarted).toBeLessThan(1000);
  await expect(page.getByRole('heading', { name: 'Thank you for confirming' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Songs for the DJ' })).toHaveCount(0);
});
