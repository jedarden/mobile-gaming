#!/usr/bin/env node
// Single-game portal build CLI (plan §6.4 DN-2/DN-3, §9 Phase 0; bead
// mobgame-93405a3b).
//
// Usage:
//   npm run portal:build -- --game <g> --portal <p> [--out <dir>]
//   node scripts/portal-build.js --game <g> --portal <p> [--out <dir>]
//
// Builds src/games/<game>/index.html through vite.portal.config.js into
// release/<portal>/<game> (or --out): base './', one game, no site public/,
// the @portal/adapter and DN-7 stub aliases, site-only markup stripped, the
// portal SDK injected first in <head>, and the game's levels.json copied to
// the bundle root. The same entry the later portal:release flow packages.
//
// Exit codes: 0 built · 1 build failure · 2 usage error, unknown game or
// portal, or missing adapter.

import { build } from 'vite';
import { PORTAL_IDS } from './portal-lib.js';
import { PORTAL_SDK_SCRIPTS, createPortalConfig } from '../vite.portal.config.js';

const USAGE = `usage: node scripts/portal-build.js --game <g> --portal <p> [--out <dir>]
  builds release/<portal>/<game>/ (or --out) from src/games/<game>/index.html
  portals: ${PORTAL_IDS.join(', ')}
  exit: 0 built, 1 build failure, 2 usage error / unknown game or portal`;

function parseArgs(argv) {
  const args = { game: null, portal: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--game') args.game = argv[(i += 1)];
    else if (a === '--portal') args.portal = argv[(i += 1)];
    else if (a === '--out') args.out = argv[(i += 1)];
    else return null;
  }
  return args;
}

function usageError(message) {
  console.error(`portal-build: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args) usageError('unknown argument');
  if (!args.game) usageError('--game is required');
  if (!args.portal) usageError('--portal is required');
  if (!PORTAL_IDS.includes(args.portal)) {
    usageError(`unknown portal "${args.portal}" (known: ${PORTAL_IDS.join(', ')})`);
  }

  // Throws with a named cause on an unknown game or a portal whose adapter
  // does not exist yet (e.g. youtube arrives with Phase 2) — a usage error.
  let config;
  try {
    config = createPortalConfig({ game: args.game, portal: args.portal, outDir: args.out });
  } catch (error) {
    usageError(error.message);
  }

  const started = process.hrtime.bigint();
  try {
    await build(config);
  } catch (error) {
    console.error(`portal-build: build failed for ${args.game}/${args.portal}`);
    console.error(error?.message ?? error);
    process.exit(1);
  }
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  const out = args.out ?? `release/${args.portal}/${args.game}`;
  const sdk = PORTAL_SDK_SCRIPTS[args.portal]
    ? `sdk injected: ${PORTAL_SDK_SCRIPTS[args.portal]}`
    : 'no sdk injected';
  console.log(`portal-build: ${args.game}/${args.portal} -> ${out} (${seconds.toFixed(1)}s, ${sdk})`);
}

main();
