import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessCallLog, harHosts, parseArgs } from '../../scripts/portal-smoke.js';

const boot = [
  { method: 'init', args: [] },
  { method: 'loadingStart', args: [] },
  { method: 'gameplayStart', args: [] },
  { method: 'loadingStop', args: [] },
];

describe('portal smoke contract', () => {
  it('parses the supported runner modes', () => {
    assert.deepEqual(parseArgs(['--game', 'water-sort', '--portal', 'crazygames', '--block-sdk', '--json']),
      { game: 'water-sort', portal: 'crazygames', adapter: null, blockSdk: true, json: true, screenshots: false });
    assert.equal(parseArgs(['--game', 'water-sort', '--portal', 'crazygames', '--screenshots']).screenshots, true);
    assert.throws(() => parseArgs(['--game', '../other', '--portal', 'crazygames']));
    assert.throws(() => parseArgs(['--game', 'water-sort', '--portal', 'crazygames', '--adapter', 'fake', '--block-sdk']));
  });

  it('requires a real SDK ad call after the first two levels', () => {
    assert.deepEqual(assessCallLog([...boot, { method: 'requestAd', args: ['midgame'], source: 'sdk' }]), []);
    assert.ok(assessCallLog(boot).some((problem) => problem.includes('saw 0')));
    assert.ok(assessCallLog([{ method: 'loadingStop' }, { method: 'init' }, { method: 'gameplayStart' }])
      .some((problem) => problem.includes('out of order')));
  });

  it('requires the init fallback when SDK traffic is blocked', () => {
    const error = { method: 'portal_error', args: [{ stage: 'init', message: 'SDK unavailable' }] };
    assert.deepEqual(assessCallLog([...boot, error], { blockSdk: true }), []);
    assert.ok(assessCallLog(boot, { blockSdk: true }).includes('missing portal_error at init'));
  });

  it('extracts distinct hosts from the saved HAR', () => {
    assert.deepEqual(harHosts({ log: { entries: [
      { request: { url: 'http://localhost:1234/' } },
      { request: { url: 'https://sdk.crazygames.com/crazygames-sdk-v3.js' } },
      { request: { url: 'http://localhost:1234/levels.json' } },
    ] } }), ['localhost', 'sdk.crazygames.com']);
  });
});
