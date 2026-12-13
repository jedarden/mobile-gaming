import { expect, test } from '@playwright/test';
import sharp from 'sharp';

const BOARD_WIDTH = 390;
const BOARD_HEIGHT = 844;
// Level 1 starts with adjacent tier-one tiles in the first two cells.
const SOURCE = { x: 51, y: 278 };
const DESTINATION = { x: 123, y: 278 };
const DRAG_PREVIEW = { x: 195, y: 660 };

async function visibleLabels(canvas, points) {
  const { data, info } = await sharp(await canvas.screenshot({ scale: 'css' }))
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });

  return points.map(({ x, y }) => {
    const centerX = Math.floor(x * info.width / BOARD_WIDTH);
    const centerY = Math.floor(y * info.height / BOARD_HEIGHT);
    let whitePixels = 0;

    // Sample the label in the middle of the tile, away from the border.
    for (let py = centerY - 6; py <= centerY + 6; py++) {
      for (let px = centerX - 6; px <= centerX + 6; px++) {
        const index = (py * info.width + px) * info.channels;
        if (data[index] > 245 && data[index + 1] > 245 && data[index + 2] > 245) {
          whitePixels++;
        }
      }
    }

    return whitePixels >= 5;
  });
}

test('Merge Games draws tier labels and updates the board after a touch merge', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The touch drag uses the Chromium DevTools Protocol.');

  const errors = [];
  page.on('pageerror', error => errors.push(error.stack ?? error.message));

  const canvas = page.locator('#game-canvas');
  const moves = page.locator('#moves-display');
  const labelPoints = [SOURCE, DESTINATION, DRAG_PREVIEW];
  const initialLabels = [true, true, false];

  await page.goto('/merge-games/');
  await expect.poll(() => visibleLabels(canvas, labelPoints), {
    message: 'both starting tiles show their labels on the first visit',
  }).toEqual(initialLabels);
  expect(errors).toEqual([]);

  const box = await canvas.boundingBox();
  const viewportPoint = ({ x, y }) => ({
    x: box.x + x * box.width / BOARD_WIDTH,
    y: box.y + y * box.height / BOARD_HEIGHT,
  });
  const session = await page.context().newCDPSession(page);

  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [viewportPoint(SOURCE)],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [viewportPoint(DRAG_PREVIEW)],
  });
  await expect.poll(() => visibleLabels(canvas, [DRAG_PREVIEW]), {
    message: 'the dragged tile shows its tier label away from the grid',
  }).toEqual([true]);
  await expect(moves).toHaveText('0');

  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [viewportPoint(DESTINATION)],
  });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(moves).toHaveText('1');
  await expect.poll(() => visibleLabels(canvas, labelPoints), {
    message: 'one tile remains labeled and the drag preview clears',
  }).toEqual([true, false, false]);

  await page.getByRole('button', { name: 'Restart level' }).tap();
  await expect(moves).toHaveText('0');
  await expect.poll(() => visibleLabels(canvas, labelPoints)).toEqual(initialLabels);

  await page.reload();
  await expect.poll(() => visibleLabels(canvas, labelPoints), {
    message: 'both starting tiles show their labels after reload',
  }).toEqual(initialLabels);
  // Reload restores a saved board. Its level goal must survive restoration,
  // so another real drag still reaches applyMerge rather than crashing.
  const restoredBox = await canvas.boundingBox();
  const restoredPoint = ({ x, y }) => ({
    x: restoredBox.x + x * restoredBox.width / BOARD_WIDTH,
    y: restoredBox.y + y * restoredBox.height / BOARD_HEIGHT,
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [restoredPoint(SOURCE)],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [restoredPoint(DESTINATION)],
  });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(moves).toHaveText('1');
  await expect.poll(() => visibleLabels(canvas, labelPoints)).toEqual([true, false, false]);
  expect(errors).toEqual([]);
});
