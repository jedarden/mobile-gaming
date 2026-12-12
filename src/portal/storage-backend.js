/**
 * Portal storage backends — plan §6.1 (DN-5), §7.1 (portal save), §7.2, EC-06.
 *
 * shared/storage.js keeps localStorage as its default physical store. Portal
 * builds swap it during portal.init() — before the game entry constructs the
 * game — so every StorageManager (shared/hints.js constructs its own) reads
 * and writes through the portal SDK's data module instead.
 *
 * CrazyGames (Phase 1): `CrazyGames.SDK.data` is localStorage-shaped, so each
 * allow-listed `mg:` key maps 1:1 onto SDK.data getItem/setItem/removeItem.
 * localStorage is never written — no dual write (plan §3). SDK.data has no
 * enumeration API, so the backend keeps a small index key listing the keys it
 * has stored; the index counts against the same budget.
 *
 * YouTube (Phase 2 hook): one `saveData` string holding the allow-listed keys
 * serialized together, written only after `loadData` resolves (EC-07). Not
 * implemented in Phase 1 — installStorageBackend() is the single install
 * point where createYoutubeBackend() will slot in.
 */

import * as telemetry from './telemetry.js';

import { setStorageBackend } from '../shared/storage.js';

/**
 * Total SDK data budget the backend enforces (EC-06).
 * CrazyGames caps stored data at 64 KiB; writes that would take the total
 * past it are refused and traced as portal_error{stage:'save-size'}.
 */
export const SAVE_BUDGET_BYTES = 64 * 1024;

/**
 * Rewarded-grant counter key (DN-6: 3 rewarded grants/day cap). Allow-listed
 * so the cap survives reloads on portals. Stored via StorageManager, i.e. as
 * full key `mg:rewarded-grants` (shape mirrors hint-tokens: {date, count}).
 */
export const REWARDED_GRANTS_KEY = 'rewarded-grants';

// Backend-owned index of the keys currently stored in SDK.data (SDK.data
// cannot enumerate its keys). Namespaced like every other key; game code
// never addresses it.
const INDEX_KEY = 'mg:portal-save-index';

// Fixed allow-listed keys (full, post-namespace form):
//   mg:settings         storage.js SETTINGS_KEY (sound/haptic/motion toggles)
//   mg:stats            per-game level progress: lastLevel (water-sort's
//                       loadProgress() resume point), stars, completed counts
//   mg:hint-tokens      shared/hints.js daily token balance
//   mg:rewarded-grants  DN-6 rewarded-grant day counter
const ALLOWED_EXACT_KEYS = new Set([
  'mg:settings',
  'mg:stats',
  'mg:hint-tokens',
  `mg:${REWARDED_GRANTS_KEY}`,
]);

// Per-game resume state. Games pass `mg:<game>:progress` (giant-runner uses
// `mg:<game>:state`) to StorageManager, which prepends its own `mg:` prefix —
// hence the doubled prefix here. Game ids are lower-case kebab.
const PROGRESS_KEY_RE = /^mg:mg:[a-z0-9][a-z0-9-]*:(?:progress|state)$/;

/**
 * Is this full (namespaced) key part of the portal save (plan §7.1)?
 *
 * Replay/history/analytics/daily/meta/scores keys are NOT allow-listed:
 * writes to them are dropped (never reach SDK.data, never counted against
 * the budget) so portal saves stay small and free of site-only data.
 *
 * @param {string} fullKey - Full `mg:`-prefixed key
 * @returns {boolean}
 */
export function isAllowedStorageKey(fullKey) {
  return ALLOWED_EXACT_KEYS.has(fullKey) || PROGRESS_KEY_RE.test(fullKey);
}

// portal_error tracing — same shape as portal.js's trace()/recordPortalError,
// kept local to avoid a portal.js <-> storage-backend import cycle. The
// telemetry bead (plan §6.1) lifts both into the funnel event stream.
function traceEnabled() {
  try {
    if (typeof window === 'undefined') return false;
    const location = window.location ?? {};
    const href = location.href ?? `http://localhost/${location.search ?? ''}`;
    return new URL(href, 'http://localhost/').searchParams.get('mgTrace') === '1';
  } catch {
    return false;
  }
}

/**
 * Record a portal_error from the storage layer (only visible with ?mgTrace=1,
 * like every facade trace).
 */
export function recordPortalError(stage, message) {
  telemetry.emit('portal_error', { stage, message: message ?? '' });
  if (!traceEnabled() || typeof window === 'undefined') return;
  if (!Array.isArray(window.__mgPortalLog)) window.__mgPortalLog = [];
  window.__mgPortalLog.push({
    method: 'portal_error',
    args: [{ stage, message: message ?? '' }],
  });
}

function byteSize(value) {
  if (value === null || value === undefined) return 0;
  return new Blob([String(value)]).size;
}

function defaultSdkData() {
  if (typeof window === 'undefined') return undefined;
  return window.CrazyGames?.SDK?.data;
}

function parseIndex(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Build the CrazyGames SDK.data backend (plan §7.1: per-key 1:1 mapping).
 *
 * @param {object} [options]
 * @param {() => object} [options.sdkData] - Returns the SDK data module
 *   (lazily, per call — the SDK must finish init before first use, which
 *   portal.init() guarantees). Defaults to window.CrazyGames.SDK.data.
 * @param {number} [options.budgetBytes] - Total-bytes cap (default 64 KiB).
 * @param {Function} [options.recordError] - portal_error recorder.
 * @returns {{getItem: Function, setItem: Function, removeItem: Function, keys: Function}}
 */
export function createCrazyGamesBackend({
  sdkData = defaultSdkData,
  budgetBytes = SAVE_BUDGET_BYTES,
  recordError = recordPortalError,
} = {}) {
  const readIndex = (data) => parseIndex(data.getItem(INDEX_KEY));

  return {
    getItem(key) {
      try {
        const data = sdkData();
        if (!data || typeof data.getItem !== 'function') return null;
        return data.getItem(key);
      } catch {
        // SDK unavailable or not yet initialized — reads see no saved data.
        return null;
      }
    },

    setItem(key, value) {
      try {
        const data = sdkData();
        if (!data || typeof data.setItem !== 'function') return false;
        const serialized = String(value);

        // Non-allow-listed keys (replay/history/analytics/daily/...) are
        // dropped: they never reach SDK.data and never count against the
        // budget. The write is a silent no-op — callers keep the value in
        // StorageManager's session cache either way.
        if (key !== INDEX_KEY && !isAllowedStorageKey(key)) return false;

        // Projected total after this write: every stored allow-listed value,
        // this key's new value, and the index itself.
        const keys = readIndex(data);
        let total = byteSize(serialized);
        for (const stored of keys) {
          if (stored === key) continue;
          total += byteSize(data.getItem(stored));
        }
        const nextKeys = keys.includes(key) ? keys : [...keys, key];
        total += byteSize(JSON.stringify(nextKeys));

        if (total > budgetBytes) {
          recordError(
            'save-size',
            `projected save ${total}B exceeds ${budgetBytes}B; refused write of "${key}"`,
          );
          return false;
        }

        // Index first: a failed value write then leaves a listed key whose
        // getItem is null (counts 0), never an unlisted stored value.
        data.setItem(INDEX_KEY, JSON.stringify(nextKeys));
        data.setItem(key, serialized);
        return true;
      } catch {
        // SDK write failure — persistence is refused, play is unaffected.
        return false;
      }
    },

    removeItem(key) {
      try {
        const data = sdkData();
        if (!data || typeof data.removeItem !== 'function') return;
        data.removeItem(key);
        const keys = readIndex(data);
        if (keys.includes(key)) {
          data.setItem(INDEX_KEY, JSON.stringify(keys.filter((k) => k !== key)));
        }
      } catch {
        // Best-effort: a stale index entry counts as 0 bytes on next write.
      }
    },

    keys() {
      try {
        const data = sdkData();
        if (!data || typeof data.getItem !== 'function') return [];
        return readIndex(data);
      } catch {
        return [];
      }
    },
  };
}

function detectPortalId() {
  try {
    // Plain member expression: vite.portal.config.js defines
    // 'import.meta.env.VITE_PORTAL' literally for portal builds.
    return import.meta.env.VITE_PORTAL ?? null;
  } catch {
    return null;
  }
}

/**
 * Install the storage backend for the bound portal. Called from
 * portal.init() before the adapter initialises and before the game entry
 * constructs the game (DN-5). Idempotent.
 *
 * @returns {string} 'crazygames' | 'youtube' | 'default' — which backend is
 *   active after the call ('youtube' = Phase 2 hook, localStorage default
 *   until the ytgame backend exists).
 */
export function installStorageBackend() {
  const portal = detectPortalId();
  if (portal === 'crazygames') {
    setStorageBackend(createCrazyGamesBackend());
    return 'crazygames';
  }
  if (portal === 'youtube') {
    // Phase 2 hook (plan §6.1, EC-07): createYoutubeBackend() will serialize
    // the allow-listed keys into one saveData string, queueing writes until
    // loadData settles. YouTube builds keep the localStorage default until
    // then — there is no YouTube build in Phase 1.
    return 'youtube';
  }
  return 'default';
}

export default {
  SAVE_BUDGET_BYTES,
  REWARDED_GRANTS_KEY,
  isAllowedStorageKey,
  recordPortalError,
  createCrazyGamesBackend,
  installStorageBackend,
};
