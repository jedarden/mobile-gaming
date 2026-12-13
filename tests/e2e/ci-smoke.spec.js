/**
 * Production-output smoke coverage used by the Argo CI workflow.
 */

import { test, expect } from '@playwright/test';
import sharp from 'sharp';

const GAMES = [
  ['brain-teaser', 'Brain Teaser'],
  ['bridge-race', 'Bridge Race'],
  ['bus-jam', 'Bus Jam'],
  ['crowd-runner', 'Crowd Runner'],
  ['giant-runner', 'Giant Runner'],
  ['jelly-shift', 'Jelly Shift'],
  ['makeover-run', 'Makeover Run'],
  ['merge-games', 'Merge Games'],
  ['parking-escape', 'Parking Escape'],
  ['pull-the-pin', 'Pull the Pin'],
  ['satisfying-asmr', 'Satisfying Clean'],
  ['save-the-character', 'Save the Character'],
  ['water-sort', 'Water Sort'],
];

test('production hub lists every game route', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Mobile Games Hub/i);

  for (const [gameId] of GAMES) {
    await expect(page.locator(`a.play-btn[href="/${gameId}/"]`)).toBeVisible();
  }
});

for (const [gameId, title] of GAMES) {
  test(`${title} production route serves its page and level data`, async ({ page }) => {
    const response = await page.goto(`/${gameId}/`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(new RegExp(title, 'i'));
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('main')).toHaveCount(1);

    const levelsResponse = await page.request.get(`/${gameId}/levels.json`);
    expect(levelsResponse.status()).toBe(200);
    const levels = await levelsResponse.json();
    expect(Array.isArray(levels)).toBe(true);
    expect(levels.length).toBeGreaterThanOrEqual(3);

    await expect(page.locator('.back-link')).toHaveAttribute('href', '../../');
  });
}

test('Bus Jam renders the first board and accepts taps', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('Failed to initialize Bus Jam')) {
      errors.push(message.text());
    }
  });

  await page.goto('/bus-jam/');
  const canvas = page.locator('#game-canvas');
  const passengers = page.locator('#passengers-display');
  await expect(passengers).toHaveText('3');

  const boardPosition = (x, y) => canvas.evaluate((element, point) => ({
    x: point.x * element.clientWidth / element.width,
    y: point.y * element.clientHeight / element.height,
  }), { x, y });

  // Sample the red bus body below its windows in the actual rendered frame.
  await expect.poll(async () => {
    const { x, y } = await boardPosition(90, 155);
    const [red, green, blue] = await sharp(await canvas.screenshot({ scale: 'css' }))
      .extract({ left: Math.floor(x), top: Math.floor(y), width: 1, height: 1 })
      .removeAlpha().raw().toBuffer();
    return red > 230 && red > green + 80 && red > blue + 80;
  }, { message: 'the red bus is visible on the first board' }).toBe(true);

  await canvas.tap({ position: await boardPosition(90, 150) });
  await canvas.tap({ position: await boardPosition(150, 150) });
  await expect(page.locator('#moves-display')).toHaveText('1');
  await expect(passengers).toHaveText('0');
  expect(errors).toEqual([]);
});
