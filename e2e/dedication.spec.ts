import { expect, test } from '@playwright/test';

const parsed = {
  title: 'Vivir Mi Vida',
  artist: null,
  dedicated_to: 'Karla',
  message: 'she just got engaged',
};

function result(text: string, route: 'cloud' | 'device') {
  return {
    text,
    route,
    fallbackReason: route === 'cloud' ? 'no_threshold' : null,
    latencyMs: 10,
    inputChars: 48,
    outputChars: text.length,
    model: route === 'device' ? 'gemini-nano' : 'gemini-3.5-flash-lite',
  };
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('guest confirms a free-text dedication and keeps the exact title', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((payload) => {
    sessionStorage.setItem('boda-lista.dedication-mock', JSON.stringify(payload));
  }, { online: result(JSON.stringify(parsed), 'device'), offline: result(JSON.stringify(parsed), 'device') });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Request a song' })).toBeVisible();
  await page.getByLabel('Your request').fill('Play Vivir mi vida for my sister Karla, she just got engaged!');
  await page.getByRole('button', { name: 'Read request' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Vivir mi vida');
  await expect(page.getByLabel('Who is it for?')).toHaveValue('Karla');
  await expect(page.getByLabel('Message to read aloud')).toHaveValue('she just got engaged');
  await expect(page.getByText('On your phone')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/guest-dedication-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Save request' }).click();
  await expect(page.getByText('Song saved')).toBeVisible();
  await expect(page.getByLabel('Your request')).toHaveValue('');
});

test('a failed parse opens an empty editable card', async ({ page }) => {
  await page.addInitScript((payload) => {
    sessionStorage.setItem('boda-lista.dedication-mock', JSON.stringify(payload));
  }, { online: result('{"title":', 'cloud'), offline: result('{"title":', 'cloud') });
  await page.goto('/');
  await page.getByLabel('Your request').fill('Play Vivir mi vida for my sister Karla');
  await page.getByRole('button', { name: 'Read request' }).click();
  await expect(page.getByText('Could not read that request. Fill in the fields.')).toBeVisible();
  await expect(page.getByText('In the cloud')).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('');
  await page.getByLabel('Title').fill('Vivir mi vida');
  await page.getByLabel('Who is it for?').fill('Karla');
  await page.getByRole('button', { name: 'Save request' }).click();
  await expect(page.getByText('Song saved')).toBeVisible();
});

test('Spanish copy is available for the song request', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'ES', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pide una canción' })).toBeVisible();
  await expect(page.getByLabel('Tu pedido')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leer pedido' })).toBeVisible();
});
