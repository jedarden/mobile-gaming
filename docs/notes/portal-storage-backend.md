# Portal storage backend (DN-5) — implementation decisions

Bead `mobgame-98d5dd63` (Phase 1, plan §6.1/§7.1/§7.2, EC-06). This note records
the decisions the plan left at category level, so sibling portal beads do not
have to reverse-engineer them from `src/portal/storage-backend.js`.

## Backend seam

`shared/storage.js` resolves its physical store per **call**, never per
instance (`getStorageBackend()`): `setStorageBackend(...)` swaps it and every
`StorageManager` — including the one `shared/hints.js` constructs at import
time — follows. A backend is `{getItem,setItem,removeItem,keys}` over full
`mg:`-prefixed string keys; `keys()` replaces localStorage's `key(i)`/`length`
enumeration (the CrazyGames data module has none at all).

A backend `setItem` that refuses a write **must not throw**: `StorageManager.set`
then keeps the value in its session cache and returns true — the game stays
playable (EC-01) and only persistence is refused.

## Allow-list (full, post-namespace keys)

| Key | Why |
|---|---|
| `mg:settings` | sound/haptic/motion toggles (`storage.js` SETTINGS_KEY) |
| `mg:stats` | **per-game level progress**: `lastLevel` is Water Sort's `loadProgress()` resume point; also stars/completed |
| `mg:hint-tokens` | `shared/hints.js` daily token balance |
| `mg:rewarded-grants` | DN-6 rewarded-grant day counter — key name exported as `REWARDED_GRANTS_KEY` from `src/portal/storage-backend.js`; DN-6 must import it, not redeclare it |
| `mg:mg:<game>:progress` / `mg:mg:<game>:state` | mid-level board resume state. The doubled prefix is real: games pass `mg:<game>:progress` and `StorageManager` prepends its own `mg:` |

`mg:stats` is included because "level progress per game" is where Water Sort's
level position actually lives — without it `loadProgress()` reads `lastLevel: 0`
and a portal player restarts at level 1 on every reload (contradicts plan §5
Scenario 4).

Everything else is dropped silently (no `portal_error`): replay/history,
`mg:mg:daily`, `mg:mg:meta`, `mg:mg:global:analytics`, scores, `playHistory`,
`gameRing`, badges. Dropped writes never reach `SDK.data` and never count
against the budget.

## CrazyGames backend specifics

- **1:1 mapping**: each allow-listed key goes to `CrazyGames.SDK.data`
  getItem/setItem/removeItem verbatim. localStorage is never written (no dual
  write) — including in the degraded path (SDK blocked): reads return null,
  writes are refused, the game keeps running off the session cache.
- **Index key** `mg:portal-save-index`: `SDK.data` cannot enumerate, so the
  backend keeps a JSON array of the keys it stored. It is backend-owned
  metadata (always writable, not game-addressable), counted against the
  budget, and self-cleans on `removeItem`.
- **64 KiB budget (EC-06)**: `setItem` projects the total (all stored
  allow-listed values + the new value + the index) and refuses writes that
  would exceed `SAVE_BUDGET_BYTES`, tracing `portal_error{stage:'save-size'}`
  (visible with `?mgTrace=1`, same log as the facade). The last good save
  stays intact; a refused write is session-cached only.

## Install point

`portal.init()` calls `installStorageBackend()` (`src/portal/storage-backend.js`)
**before** adapter init and before the game entry constructs the game. The
portal id comes from `import.meta.env.VITE_PORTAL` (build define in
`vite.portal.config.js`) — not hostname detection (forbidden). `youtube`
returns a Phase 2 hook (one `saveData` string after `loadData` settles,
EC-07); the site/default path leaves localStorage in place.

## Notes for sibling beads

- **Checker (`local-storage-progress` rule)**: `shared/storage.js` legitimately
  contains `localStorage` references — it is the site default behind
  `setStorageBackend`. Portal bundles route around it at runtime; grep the
  *bundle* for direct progress writes, not the shared source.
- **Direct localStorage writers that bypass the backend** (portal builds must
  not rely on them): `shared/analytics.js` (`mg:global:analytics` — telemetry
  bead), `shared/meta.js`, `shared/endless.js` best-scores, and
  `giant-runner`/`makeover-run` game entries (not Phase 1 games). Water Sort
  itself goes entirely through `shared/storage.js`.
- **DN-6**: import `REWARDED_GRANTS_KEY` and store `{date, count}` (same shape
  as hint tokens) so the 3-grants/day cap survives reloads.
