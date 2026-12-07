#!/usr/bin/env node
// JSON health table for every enabled release pair.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { loadGames } from './portal-games.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let pairs;
try { pairs = loadGames(); }
catch (error) {
  console.log(JSON.stringify({ rows: [], error: error.message }));
  process.exit(1);
}

const browserPath = process.env.PORTAL_SMOKE_CHROMIUM || chromium.executablePath();
const browserAvailable = existsSync(browserPath);
const rows = [];
for (const { game, portal } of pairs) {
  const row = { game, portal, build: 'skipped', check: 'skipped', smoke: 'skipped' };
  for (const step of ['build', 'check', 'smoke']) {
    if (step === 'smoke' && !browserAvailable) {
      row.smokeReason = `Chromium unavailable: ${browserPath}`;
      break;
    }
    const args = [`${ROOT}/scripts/portal-${step}.js`, '--game', game, '--portal', portal];
    if (step !== 'build') args.push('--json');
    const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
    row[step] = result.status === 0 ? 'pass' : 'fail';
    if (result.status !== 0) {
      row[`${step}Reason`] = (result.stderr || result.stdout || result.error?.message ||
        `exit ${result.status ?? 'signal'}`).trim();
      if (step === 'build') row.checkReason = 'build failed';
      if (step !== 'smoke') row.smokeReason = `${step} failed`;
      break;
    }
  }
  rows.push(row);
}
console.log(JSON.stringify({ rows }));
process.exitCode = rows.some((row) => row.build === 'fail' || row.check === 'fail' || row.smoke === 'fail') ? 1 : 0;
