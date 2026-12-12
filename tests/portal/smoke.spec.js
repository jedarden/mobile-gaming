import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assessCallLog, evalRewardedGrant, findStuckSequence, harHosts, parseArgs } from '../../scripts/portal-smoke.js';
import { canPour, pour } from '../../src/games/water-sort/state.js';

const boot = [
  { method: 'init', args: [] },
  { method: 'loadingStart', args: [] },
  { method: 'gameplayStart', args: [] },
  { method: 'loadingStop', args: [] },
];

function stateFromLevel(level) {
  return {
    tubes: level.tubes.map((segments, i) => ({ id: i, segments: [...segments] })),
    maxSegments: level.maxSegments,
  };
}

function replay(state, moves) {
  let current = state;
  for (const [from, to] of moves) {
    assert.ok(canPour(current, from, to), `replayed move ${from}->${to} was legal`);
    current = pour(current, from, to);
  }
  return current;
}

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

  it('keeps the rewarded transition free of any later midgame', () => {
    const rewarded = { method: 'requestAd', args: ['rewarded'], source: 'sdk' };
    // No rewarded request yet: the new rules must stay inert for degraded runs.
    assert.deepEqual(assessCallLog([...boot, { method: 'requestAd', args: ['midgame'], source: 'sdk' }]), []);
    assert.deepEqual(assessCallLog([...boot, { method: 'requestAd', args: ['midgame'], source: 'sdk' }, rewarded]), []);
    assert.ok(assessCallLog([...boot, rewarded, rewarded]).some((problem) => problem.includes('one rewarded request')));
    assert.ok(assessCallLog([...boot, rewarded, { method: 'requestAd', args: ['midgame'], source: 'sdk' }])
      .some((problem) => problem.includes('midgame requested on the rewarded transition')));
    // A midgame strictly BEFORE the rewarded request is the legal session shape.
    assert.deepEqual(assessCallLog([...boot, { method: 'requestAd', args: ['midgame'], source: 'sdk' }, rewarded]), []);
  });

  it('extracts distinct hosts from the saved HAR', () => {
    assert.deepEqual(harHosts({ log: { entries: [
      { request: { url: 'http://localhost:1234/' } },
      { request: { url: 'https://sdk.crazygames.com/crazygames-sdk-v3.js' } },
      { request: { url: 'http://localhost:1234/levels.json' } },
    ] } }), ['localhost', 'sdk.crazygames.com']);
  });
});

describe('smoke stuck-sequence search', () => {
  const levels = JSON.parse(readFileSync(new URL('../../src/games/water-sort/levels.json', import.meta.url), 'utf8'));
  const list = Array.isArray(levels) ? levels : levels.levels;

  it('finds a replayable dead end on level 5 and nowhere it must not', () => {
    const level5 = stateFromLevel(list[4]);
    const moves = findStuckSequence(level5);
    assert.ok(moves?.length, 'level 5 has a reachable dead end');
    const stuck = replay(level5, moves);
    assert.equal(stuck.status, 'playing', 'the search never records a winning state');
    assert.ok(moves.length <= 3, 'the shortest dead end on level 5 is short');
  });

  it('reports null when no dead end is reachable', () => {
    // Levels 4 and 6 cannot dead-end from their pristine boards.
    assert.equal(findStuckSequence(stateFromLevel(list[3])), null);
    assert.equal(findStuckSequence(stateFromLevel(list[5])), null);
  });

  it('never returns a winning sequence', () => {
    // Level 1 solves quickly; every returned path must land on STUCK, not WIN.
    const moves = findStuckSequence(stateFromLevel(list[0]));
    if (moves) {
      const end = replay(stateFromLevel(list[0]), moves);
      assert.notEqual(end.status, 'won');
    }
  });
});

describe('rewarded grant consistency', () => {
  it('accepts a grant backed by the SDK success signal', () => {
    assert.deepEqual(evalRewardedGrant({
      sdkEvent: 'adFinished', result: 'granted', tokensBefore: 2, tokensAfter: 5,
    }), []);
  });

  it('rejects a grant without the SDK success signal', () => {
    assert.ok(evalRewardedGrant({
      sdkEvent: 'adError', result: 'granted', tokensBefore: 2, tokensAfter: 5,
    }).some((problem) => problem.includes('without SDK success')));
    assert.ok(evalRewardedGrant({
      sdkEvent: null, result: 'unavailable', tokensBefore: 2, tokensAfter: 5,
    }).some((problem) => problem.includes('tokens changed')));
    assert.ok(evalRewardedGrant({
      sdkEvent: 'adFinished', result: 'unavailable', tokensBefore: 2, tokensAfter: 5,
    }).some((problem) => problem.includes('telemetry result')));
  });

  it('accepts a completed-or-failed local ad that grants nothing', () => {
    assert.deepEqual(evalRewardedGrant({
      sdkEvent: 'adError', result: 'unavailable', tokensBefore: 2, tokensAfter: 2,
    }), []);
    assert.deepEqual(evalRewardedGrant({
      sdkEvent: null, result: 'unavailable', tokensBefore: 2, tokensAfter: 2,
    }), []);
  });
});
