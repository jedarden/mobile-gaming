import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  capabilities: { ads: true, rewarded: true, cloudSave: false, score: false, share: false },
  init: vi.fn(async () => {}),
  requestAd: vi.fn(async () => 'shown'),
  loadingStart: vi.fn(),
}));
vi.mock('@portal/adapter', () => ({ ...fake, default: fake }), { virtual: true });

let values;
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_PORTAL', 'fake');
  values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  fake.init.mockReset().mockResolvedValue();
  fake.requestAd.mockReset().mockResolvedValue('shown');
  fake.loadingStart.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('portal funnel telemetry', () => {
  it('uses the fixed shape and the shared analytics trim', async () => {
    const telemetry = await import('../../src/portal/telemetry.js');
    const { getEvents } = await import('../../src/shared/analytics.js');
    telemetry.setGame('water-sort');
    telemetry.setLevel(3);
    const event = telemetry.emit('level_complete', { moves: 8 });
    expect(event).toEqual({
      name: 'level_complete', gameId: 'water-sort', portal: 'fake',
      levelId: 3, ts: expect.any(Number), props: { moves: 8 },
    });
    expect(getEvents()).toEqual([event]);
    expect(telemetry.emit('unknown')).toBeNull();
    for (let i = 0; i < 500; i += 1) telemetry.emit('hint_used', { i });
    expect(getEvents()).toHaveLength(500);
    expect(getEvents()[0].props.i).toBe(0);
    vi.stubEnv('VITE_PORTAL', undefined);
    expect(telemetry.emit('level_start')).toBeNull();
  });

  it('records fake adapter results and portal errors with the active level', async () => {
    const telemetry = await import('../../src/portal/telemetry.js');
    const portal = await import('../../src/portal/portal.js');
    const { getEvents } = await import('../../src/shared/analytics.js');
    telemetry.setGame('water-sort');
    telemetry.setLevel(3);

    expect(await portal.adBreak('level-complete', { levelsCompletedThisSession: 3 })).toBe('shown');
    fake.requestAd.mockResolvedValueOnce('granted');
    expect(await portal.rewarded()).toBe('granted');
    fake.loadingStart.mockImplementationOnce(() => { throw new Error('SDK failed'); });
    portal.loadingStart();

    expect(getEvents().map(({ name }) => name)).toEqual([
      'ad_midgame', 'ad_rewarded', 'portal_error',
    ]);
    expect(getEvents()[0]).toMatchObject({ levelId: 3, props: { result: 'shown' } });
    expect(getEvents()[1]).toMatchObject({ levelId: 3, props: { result: 'granted' } });
    expect(getEvents()[2]).toMatchObject({ levelId: 3, props: { stage: 'loadingStart', message: 'SDK failed' } });
  });
});
