#!/usr/bin/env node
// Build, check and package every enabled catalog pair.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadGames } from './portal-games.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let pairs;
try { pairs = loadGames(); }
catch (error) { console.error(`portal-release: ${error.message}`); process.exit(1); }

let failed = false;
for (const { game, portal } of pairs) {
  for (const step of ['build', 'check', 'package']) {
    const result = spawnSync(process.execPath,
      [`${ROOT}/scripts/portal-${step}.js`, '--game', game, '--portal', portal],
      { cwd: ROOT, stdio: 'inherit' });
    if (result.status !== 0) {
      console.error(`portal-release: ${game}/${portal} ${step} failed (exit ${result.status ?? 'signal'})`);
      failed = true;
      break;
    }
  }
}
process.exitCode = failed ? 1 : 0;
