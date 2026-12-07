// Release catalog validation shared by release and doctor.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTAL_SDKS } from './portal-lib.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function validateGames(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.schema !== 1 ||
      !data.games || typeof data.games !== 'object' || Array.isArray(data.games)) {
    return ['expected schema 1 with a games object'];
  }
  if (!Object.keys(data.games).length) errors.push('games must not be empty');
  for (const [game, entry] of Object.entries(data.games)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(game)) errors.push(`${game}: invalid game id`);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${game}: expected a game object`);
      continue;
    }
    if (!Array.isArray(entry.enabled) || !entry.enabled.length) {
      errors.push(`${game}: enabled must be a nonempty array`);
    } else {
      const seen = new Set();
      for (const portal of entry.enabled) {
        if (!Object.hasOwn(PORTAL_SDKS, portal)) errors.push(`${game}: unknown portal ${portal}`);
        if (seen.has(portal)) errors.push(`${game}: duplicate portal ${portal}`);
        seen.add(portal);
      }
    }
    if (typeof entry.version !== 'string' || !SEMVER.test(entry.version)) {
      errors.push(`${game}: version must be semver`);
    }
    for (const field of ['title', 'description']) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) errors.push(`${game}: ${field} is required`);
    }
    for (const input of ['mouse', 'touch', 'keyboard']) {
      if (typeof entry.controls?.[input] !== 'string' || !entry.controls[input].trim()) {
        errors.push(`${game}: controls.${input} is required`);
      }
    }
    if (!['any', 'landscape', 'portrait'].includes(entry.orientation)) {
      errors.push(`${game}: invalid orientation`);
    }
  }
  return errors;
}

export function loadGames(root = ROOT) {
  const data = JSON.parse(readFileSync(join(root, 'portal', 'games.json'), 'utf8'));
  const errors = validateGames(data);
  if (errors.length) throw new Error(errors.join('; '));
  return Object.entries(data.games).flatMap(([game, entry]) =>
    entry.enabled.map((portal) => ({ game, portal })));
}
