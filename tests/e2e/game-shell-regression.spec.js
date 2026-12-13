import { test, expect } from '@playwright/test';

test('Pull the Pin keeps navigation inside its shell and responds on the live canvas', async ({ page }) => {
  await page.setViewportSize({ width: 384, height: 692 });
  await page.goto('/pull-the-pin/');
  await expect(page.locator('#game-container .mg-level-nav')).toHaveCount(1);
  await expect(page.locator('canvas')).toHaveCount(1);
  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();
  await page.waitForFunction(() => window.__ptpGame?.getState?.()?.pins?.length > 0);
  const position = await canvas.evaluate(element => {
    const box = element.getBoundingClientRect();
    const pin = window.__ptpGame.getState().pins.find(pin => !pin.removed);
    return { x: box.x + pin.x * box.width / element.width,
      y: box.y + pin.y * box.height / element.height };
  });
  await page.touchscreen.tap(position.x, position.y);
  await expect.poll(() => page.evaluate(() =>
    window.__ptpGame.getState().pins.some(pin => pin.removed))).toBe(true);
});

for (const game of ['bridge-race', 'crowd-runner', 'giant-runner', 'jelly-shift', 'makeover-run']) {
  test(`${game} closed dialogs leave the phone board available`, async ({ page }) => {
    await page.setViewportSize({ width: 384, height: 692 });
    await page.goto(`/${game}/`);
    const settings = page.locator('#settings-overlay');
    await expect(settings).toHaveAttribute('aria-hidden', 'true');
    await expect(settings).toBeHidden();
    const board = page.locator('.game-board');
    await expect(board).toBeVisible();
    const box = await board.boundingBox();
    expect(box.height).toBeGreaterThan(0);
    // Closed win/settings panels must not participate in the shell's layout.
    expect(await page.locator('.overlay[aria-hidden="true"]').evaluateAll(elements =>
      elements.every(element => element.getClientRects().length === 0))).toBe(true);
    await page.locator('#btn-settings').click();
    await expect(settings).toBeVisible();
    await page.locator('#btn-close-settings').click();
    await expect(settings).toBeHidden();
  });
}
