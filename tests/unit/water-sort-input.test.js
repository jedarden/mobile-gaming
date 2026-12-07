/**
 * Water Sort Input — Unit Tests
 * @vitest-environment jsdom
 *
 * Tests createInput for the Phaser-based input handling.
 * With Phaser, input is handled by the scene, so this tests the wiring
 * of callbacks through the renderer.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock shared/input.js (still imported but not used by new input.js) ───────────

vi.mock('../../src/shared/input.js', () => ({
  onTap: vi.fn(),
  disableTouchActions: vi.fn()
}));

vi.mock('../../src/games/water-sort/renderer.js', () => ({
  createRenderer: vi.fn(),
}));

import { createInput } from '../../src/games/water-sort/input.js';
import { WaterSortGame } from '../../src/games/water-sort/game.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

const makeCanvas = () => ({ addEventListener: vi.fn() });
const makeRenderer = () => ({
  setOnTubeTap: vi.fn(),
});

// ─────────────────────────────────────────────────────────────────────────────

describe('water-sort createInput', () => {
  let canvas, renderer, onTubeTap;

  beforeEach(() => {
    canvas = makeCanvas();
    onTubeTap = vi.fn();
  });

  function setup(overrides = {}) {
    renderer = makeRenderer();
    const input = createInput({ canvas, renderer, onTubeTap, ...overrides });
    input.init();
    return input;
  }

  it('wires onTubeTap callback to renderer on init', () => {
    setup();
    expect(renderer.setOnTubeTap).toHaveBeenCalledWith(onTubeTap);
  });

  it('does not throw when onTubeTap is undefined', () => {
    expect(() => setup({ onTubeTap: undefined })).not.toThrow();
  });

  it('destroy clears the callback from renderer', () => {
    const input = setup();
    input.destroy();
    expect(renderer.setOnTubeTap).toHaveBeenCalledWith(null);
  });

  it('destroy before init is safe', () => {
    renderer = makeRenderer();
    const input = createInput({ canvas, renderer, onTubeTap });
    expect(() => input.destroy()).not.toThrow();
  });

  it('init is idempotent — calling init twice only wires once', () => {
    const input = setup();
    input.init(); // second init
    // setOnTubeTap should have been called once (the second init does nothing)
    expect(renderer.setOnTubeTap).toHaveBeenCalledTimes(1);
  });

  it('destroy allows re-init', () => {
    const input = setup();
    input.destroy();
    input.init();
    // Called once for init, once for destroy (null), once for re-init
    expect(renderer.setOnTubeTap).toHaveBeenCalledTimes(3);
  });
});

describe('WaterSortGame desktop keyboard input', () => {
  function makeGame(tubeCount = 10) {
    const game = Object.create(WaterSortGame.prototype);
    game.animating = false;
    game.state = {
      status: 'playing',
      selectedTube: null,
      tubes: Array.from({ length: tubeCount }, () => ({ segments: ['red'] })),
    };
    game.selectedTube = null;
    game.handleTubeTap = vi.fn();
    game.undo = vi.fn();
    game.restartLevel = vi.fn();
    game.hintSession = { showHint: vi.fn() };
    game.updateHintButton = vi.fn();
    game.render = vi.fn();
    return game;
  }

  function keyEvent(key, modifiers = {}) {
    return {
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
      ...modifiers,
    };
  }

  it('maps 1-9 and 0 to tube taps, including the tenth tube', () => {
    const game = makeGame();
    for (const [key, index] of [['1', 0], ['9', 8], ['0', 9]]) {
      game.handleKeyDown(keyEvent(key));
      expect(game.handleTubeTap).toHaveBeenLastCalledWith(index);
    }
  });

  it('supports U undo, plain R restart, and H hint', () => {
    const game = makeGame();
    game.handleKeyDown(keyEvent('u'));
    game.handleKeyDown(keyEvent('R'));
    game.handleKeyDown(keyEvent('h'));
    expect(game.undo).toHaveBeenCalledOnce();
    expect(game.restartLevel).toHaveBeenCalledOnce();
    expect(game.hintSession.showHint).toHaveBeenCalledOnce();
  });

  it('keeps Ctrl+Z and does not turn Ctrl+R into a restart', () => {
    const game = makeGame();
    const undoEvent = keyEvent('z', { ctrlKey: true });
    const restartEvent = keyEvent('r', { ctrlKey: true });
    game.handleKeyDown(undoEvent);
    game.handleKeyDown(restartEvent);
    expect(game.undo).toHaveBeenCalledOnce();
    expect(game.restartLevel).not.toHaveBeenCalled();
    expect(undoEvent.preventDefault).toHaveBeenCalledOnce();
    expect(restartEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('clears selection on Escape without preventing the browser default', () => {
    const game = makeGame();
    game.selectedTube = 2;
    game.state.selectedTube = 2;
    const event = keyEvent('Escape');
    game.handleKeyDown(event);
    expect(game.selectedTube).toBeNull();
    expect(game.state.selectedTube).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
