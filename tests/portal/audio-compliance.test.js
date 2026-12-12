import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@portal/adapter', async () => {
  const fake = await import('../../src/portal/adapters/fake.js');
  return { ...fake, default: fake.default };
}, { virtual: true });

beforeEach(() => {
  vi.resetModules();
  delete globalThis.window;
});

describe('effective portal audio', () => {
  const combinations = Array.from({ length: 16 }, (_, bits) => ({
    inGameSetting: !!(bits & 1),
    portalMuted: !!(bits & 2),
    adPlaying: !!(bits & 4),
    paused: !!(bits & 8),
  }));

  it.each(combinations)('uses all four gates: %o', async (state) => {
    const audio = await import('../../src/shared/audio.js');
    audio.setSoundEnabled(state.inGameSetting);
    audio.setPortalMuted(state.portalMuted);
    audio.setAdPlaying(state.adPlaying);
    audio.setPortalPaused(state.paused);

    expect(audio.isSoundEnabled()).toBe(state.inGameSetting);
    expect(audio.isEffectiveAudioEnabled()).toBe(
      state.inGameSetting && !state.portalMuted && !state.adPlaying && !state.paused,
    );
  });

  it('mutes at adStarted, restores at adFinished, and keeps the player setting', async () => {
    const fake = await import('@portal/adapter');
    const portal = await import('../../src/portal/portal.js');
    const audio = await import('../../src/shared/audio.js');
    fake.reset();
    const ctx = {
      state: 'suspended',
      resume: vi.fn(async function resume() { this.state = 'running'; }),
      suspend: vi.fn(function suspend() { this.state = 'suspended'; }),
    };
    globalThis.window = { AudioContext: vi.fn(() => ctx) };
    await portal.init();
    await audio.resumeAudio();

    let callbacks;
    let resolveAd;
    fake.scriptAdOutcomes((cb) => {
      callbacks = cb;
      return new Promise((resolve) => { resolveAd = resolve; });
    });

    const request = portal.rewarded();
    expect(audio.isEffectiveAudioEnabled()).toBe(true);
    expect(ctx.suspend).not.toHaveBeenCalled();

    callbacks.adStarted();
    expect(audio.isEffectiveAudioEnabled()).toBe(false);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(audio.isSoundEnabled()).toBe(true);

    callbacks.adFinished();
    resolveAd('granted');
    expect(await request).toBe('granted');
    expect(audio.isEffectiveAudioEnabled()).toBe(true);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(audio.isSoundEnabled()).toBe(true);
  });

  it('applies portal mute and pause events without changing the saved sound toggle', async () => {
    const fake = await import('@portal/adapter');
    const portal = await import('../../src/portal/portal.js');
    const audio = await import('../../src/shared/audio.js');
    fake.reset();
    await portal.init();

    fake.emitAudioChange(false);
    expect(audio.isEffectiveAudioEnabled()).toBe(false);
    expect(audio.isSoundEnabled()).toBe(true);
    fake.emitAudioChange(true);
    expect(audio.isEffectiveAudioEnabled()).toBe(true);

    fake.emitPause();
    expect(audio.isEffectiveAudioEnabled()).toBe(false);
    fake.emitResume();
    expect(audio.isEffectiveAudioEnabled()).toBe(true);
    expect(fake.calls.some(({ method }) => method === 'gameplayStop')).toBe(false);
  });

  it('waits for the next gesture when an interrupted context cannot resume immediately', async () => {
    const audio = await import('../../src/shared/audio.js');
    const listeners = new Map();
    globalThis.document = {
      addEventListener: vi.fn((name, callback) => listeners.set(name, callback)),
      removeEventListener: vi.fn((name) => listeners.delete(name)),
    };
    const ctx = {
      state: 'suspended',
      resume: vi.fn().mockImplementationOnce(async function resume() {
        this.state = 'running';
      }).mockRejectedValueOnce(new Error('gesture required')).mockImplementation(async function resume() {
        this.state = 'running';
      }),
      suspend: vi.fn(function suspend() { this.state = 'suspended'; }),
    };
    globalThis.window = { AudioContext: vi.fn(() => ctx) };
    await audio.resumeAudio();
    audio.setAdPlaying(true);
    audio.setAdPlaying(false);
    await Promise.resolve();
    expect(listeners.has('touchend')).toBe(true);
    listeners.get('touchend')();
    await Promise.resolve();
    expect(ctx.state).toBe('running');
    delete globalThis.document;
  });
});
