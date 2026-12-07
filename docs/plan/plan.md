# Portal Publishing — Water Sort, Bus Jam and Parking Escape on CrazyGames and YouTube Playables

> Turn three existing mobile-gaming puzzle games into ad-monetized, portal-ready bundles for
> CrazyGames and YouTube Playables, built and checked by one release pipeline.

**Type:** Integration
**Status:** Locked (plan-review 2026-12-06, `docs/notes/plan-review-2026-12-06.md`)
**Last updated:** 2026-12-06
**Owning bead (planning):** `mobgame-a2385ef4`
**Predecessor plan:** `docs/implementation/plan.md` (how the 13 games were built; still authoritative
for game internals — this plan does not restate it)

---

## 1. Mission & North Star

**North Star:** Success is when a player opens Water Sort inside CrazyGames or YouTube Playables,
plays with keyboard, mouse or touch at any supported viewport, sees portal-served ads only at level
transitions, can opt into a rewarded ad for hint tokens, keeps progress across sessions through the
portal's save API, and the portal's developer dashboard reports plays, playtime and revenue.

**Background:** mobile-gaming (`https://mobile-gaming.pages.dev`) ships 13 browser games
(8 Phaser 3, 5 Three.js) on Cloudflare Pages with no monetization. Two December 2026 reports set
the opportunity: a solo developer's Claude-built CrazyGames title reached 750k plays and about
EUR 120/day after CrazyGames' Basic Launch scored it 14/15 desktop and 13/15 mobile; revenue doubled
once rewarded and midgame ads were added, and drop-off points found with analytics were fixed
(X: Tschinkel_ status 2128384940475875800). A second developer reported more than USD 100 in the
first days of YouTube Playables monetization (X: anulagarwal status 2127242201151492252).

Verified portal facts that shape this plan (full sources in `docs/research/portal-crazygames.md`,
`docs/research/portal-youtube-playables.md`, `docs/research/portal-poki.md`):
- **CrazyGames** releases in two stages. Basic Launch (7-21 days, at least 500 plays) has **all ads
  disabled** and is scored on average playtime, D1 retention, conversion (visit → play of ≥ 1 min)
  and, for submissions after 2026-11-23, thumbnail CTR. Revenue share starts only at Full Launch,
  which requires the SDK, progress save and the mute setting. Limits: initial download ≤ 50 MB
  (≤ 20 MB for the mobile homepage), total ≤ 250 MB, ≤ 1500 files, relative paths only.
- **YouTube Playables** developer access is **early access by interest form; the publishing portal
  is invitation-only**; revenue share is a pilot with select creators. Hard rules: no network
  requests except the SDK, progress only via `saveData`, pause only via `onPause`/`onResume` (no Page
  Visibility API), no `navigator.language`, no share prompts, QR codes or external links, single
  page app, any aspect ratio 9:32-32:9, initial bundle < 30 MiB, files < 30 MiB, ≤ 8000 files.

### 1.1 Games chosen, and why (decided)

Inventory taken 2026-12-06 from the repository, not from prose:

| Game | Engine | Committed levels (`levels.json` / `levels/`) | Generator | Unit test files | Hint tokens | Initial JS gz |
|---|---|---|---|---|---|---|
| **Water Sort** | Phaser | 30 / 51 | yes | 7 | yes (`shared/hints.js`) | 338 KB |
| **Bus Jam** | Phaser | 30 / 30 | yes | 5 | `getHint` in state, no tokens | 341 KB |
| **Parking Escape** | Phaser | 13 / 74 | yes | 4 | yes | 340 KB |
| Pull the Pin | Phaser | 12 / 20 | yes | 4 | yes | 343 KB |
| Crowd Runner (and 4 other runners) | Three.js | 9-10 / 15-20 | yes | 3 | no | 130-135 KB |

Chosen: **Water Sort** (flagship, first slice), then **Bus Jam** and **Parking Escape**.
Reasons: genres with proven portal demand; each has a tested solvable-level generator, so portal
builds can continue past the curated levels and average playtime — the first Basic Launch metric — is
not capped by hand-authored levels (today no game wires this: Water Sort stops at level 30 and Parking
Escape at 13; see the continuation decision below); each has a hint/undo affordance that becomes the rewarded-ad reward; they have the deepest
test coverage; and they share one Phaser vendor chunk, so one portal build path covers all three.
The Three.js runners are held: short sessions, thin level corpora, and a 3D runner is judged harder
on visual quality. Pull the Pin is the fourth candidate if one of the three fails QA.

**Content continuation past the curated levels (locked, DN-1).** Portal builds continue after the
last `levels.json` level with generated levels from the game's `generator.js` through
`shared/endless.js` `createEndlessSession`, seeded by level index (level N is identical for every
player), at the hardest curated tier; the HUD shows "Level N" without a total.
**Because:** the generators and their solvability validators exist and run in `npm run test:levels`.
**Rejected:** concatenating `levels/` files into `levels.json` — still finite (Parking Escape would stop
at 74). **Enforced by:** per-game integration test "after the last curated level, Next loads a solvable
generated level"; the smoke run crosses that boundary. **Revisit if:** generated-level drop-off exceeds
curated-level drop-off by more than 2x in funnel data.

**Revenue order (decided):** CrazyGames first — it is open to any developer and pays from Full
Launch. YouTube Playables second — the bundle is built and certified-ready, but publishing and
revenue depend on an invitation the operator must obtain (§16 Q2).

## 2. Non-Goals (Explicit Scope Boundaries)

- **No changes to the public site's behavior.** `mobile-gaming.pages.dev` keeps its hub, share
  buttons, PWA and service worker and shows no ads; portal behavior exists only in portal builds,
  because the site is the free showcase and its Cloudflare deploy pipeline is outside this plan.
- **No new games and no gameplay redesign.** Only changes portal QA demands (input, layout, ad
  breaks, save data, store art) are in scope; level design and art passes are a separate outcome.
- **No banner ads.** CrazyGames banners are disabled in Basic Launch and in its mobile app, must
  not cover game UI, and our games have no long-lived "useful screen" to host them; video ads only.
- **No Poki in this plan (held).** Poki is application-only and hand-picked, and its default deal is
  5-year web exclusivity that counts YouTube Playables and other portals as "web" — signing a game
  with Poki would block that game on CrazyGames and Playables. Entry gate: an operator decision per
  title, made before that title ships anywhere else on the web; a Poki adapter is then a new phase on
  the same adapter interface.
- **No Three.js runners (held).** Entry gate: Phase 3 accepted and one chosen game earning on
  CrazyGames; then a runner is evaluated against portal QA as its own plan.
- **No account creation, form submission, agreement, rating questionnaire, payout or tax setup by
  agents.** These are one-way, identity-bound actions; every one is a `human` bead (§13.1).
- **No multiplayer, accounts, leaderboard backend or IAP.** Portal SDKs provide what is needed; a
  backend adds hosting and privacy obligations for no first-slice revenue.

## 3. Hard Requirements (Non-Negotiable)

- Portal builds **MUST** be produced from the same source as the site; portal behavior **MUST** be
  selected at build time by `VITE_PORTAL` (`none` | `crazygames` | `youtube` | `fake`).
- A portal build **MUST** use relative paths only (Vite `base: './'`) and contain exactly one game.
- A portal build **MUST NOT** contain an outbound link, a share button or prompt, clipboard writes,
  a QR code, a PWA manifest, a service worker registration, a custom fullscreen button, an exit/quit
  button, or any network request other than its portal SDK and bundle-relative files.
- A portal build **MUST NOT** load more than one portal SDK; the `none` build (the site) **MUST NOT**
  load any portal SDK.
- Midgame ads **MUST** be requested only at the ad break point (§4), never during active play, never
  on navigation buttons, never before the player has completed 3 levels in the session (CrazyGames
  pacing guidance), and never on a transition that offered a rewarded ad. The game **MUST NOT**
  implement its own ad cooldown timer — CrazyGames (3-minute cap) and YouTube enforce frequency.
- Rewarded ads **MUST** be opt-in from a labelled button with a video icon, shown only on the level
  result overlay (never on the active gameplay screen), beside a "No thanks" button of identical
  size, font and color — and only on the STUCK/FAIL overlay, never the WIN overlay, so WIN → Next
  stays the midgame slot (DN-6); the reward **MUST** be granted only on the SDK's success signal; the button
  **MUST** be hidden when ads are unavailable (Basic Launch `adsDisabled`, adblock, not enrolled).
  Hint tokens keep their existing free daily replenish, so the ad is never the only path.
- Game audio **MUST** be muted while an ad plays (from `adStarted`), whenever the portal reports
  audio disabled/muted (CrazyGames `settings.muteAudio` overrides the in-game toggle), and while
  paused; it **MUST** return to the player's own setting afterwards.
- On YouTube, the game **MUST** pause only via `ytgame.system.onPause`/`onResume`, persist progress
  only via `saveData` (after an awaited `loadData`), take locale only from `getLanguage()`, and
  **MUST NOT** call `preventDefault()` on `Escape`.
- On CrazyGames, progress **MUST** be stored only in the SDK `data` module (no localStorage dual
  write), and device type **MUST** come from `SDK.user.systemInfo`, not touch detection.
- Gameplay **MUST** be fully operable by touch and mouse (and keyboard on desktop), and **MUST** stay
  playable and legible at every CrazyGames reference iframe size and every YouTube aspect ratio from
  9:32 to 32:9, including starting at a zero-size viewport.
- Each portal bundle **MUST** pass `npm run portal:check` (§14) before it is offered for upload.
- **Forbidden dependencies/patterns:** GitHub Actions workflows; Kubernetes `Job`/`CronJob`;
  `:latest` image tags; credentials in the repository or in argv; runtime detection of "which portal
  am I on" by hostname; ad SDKs other than the portal's own; any third-party script in YouTube builds;
  code obfuscation (minification only).

### 3.1 Normative Language

The key words MUST, MUST NOT, SHOULD, SHOULD NOT, and MAY follow RFC 2119. When capitalized they
are binding; in lowercase prose they are descriptive.

## 4. Glossary

- **Portal** — a third-party site that hosts the game in an iframe and serves ads: CrazyGames,
  YouTube Playables (Poki held).
- **Portal build** — `vite build` of exactly one game with `VITE_PORTAL` set to a portal id, output
  under `release/<portal>/<game>/`.
- **Portal bundle** — the zip of one portal build plus its `portal-manifest.json`, named
  `<game>-<portal>-<version>+<sha7>.zip`. This is the artifact a human uploads.
- **Adapter** — the module under `src/portal/adapters/` that implements the facade interface (§14)
  for one portal.
- **Midgame ad** — an interstitial between levels (CrazyGames `requestAd('midgame')`; YouTube
  `ytgame.ads.requestInterstitialAd()`).
- **Rewarded ad** — an opt-in ad that grants a reward on success (CrazyGames `requestAd('rewarded')`;
  YouTube `requestRewardedAd('hint-tokens')`). Here the reward is +3 hint tokens.
- **Ad break point** — the single place a midgame may be requested: after the player presses
  "Next Level" in `shared/retry.js` `RetryOverlay` and before the next level loads.
- **Level result overlay** — the existing `RetryOverlay` shown on level complete or fail; the only
  surface that may show the rewarded offer.
- **Basic Launch / Full Launch** — CrazyGames' two release stages (§1). Basic Launch: ads disabled,
  scored on playtime, D1 retention, conversion and CTR. Full Launch: SDK, ads, revenue share.
- **Funnel event** — one of the fixed analytics events in §7.1.
- **Fake adapter** — a test adapter that records every call and resolves ads with scripted outcomes;
  the oracle for game-side integration.
- **ytgame stub** — `tests/portal/ytgame-stub.js`, a local implementation of the `ytgame` API surface
  (from Google's published `index.d.ts`) that records calls; YouTube's real SDK is a no-op when
  served locally, so the stub is the automated YouTube oracle.

## 5. Acceptance Scenarios

### Scenario 1: CrazyGames happy path (Water Sort)
- **Setup:** `npm ci && npm run portal:build -- --game water-sort --portal crazygames`; bundle served
  from `http://localhost` so the real SDK runs in its `local` environment.
- **Action:** load; complete levels 1-4, pressing Next Level after each; fail level 5 and accept
  the rewarded offer.
- **Expected:** `init` resolves before any other SDK call; `loadingStart`/`loadingStop` bracket boot;
  `gameplayStart` on each level start and `gameplayStop` on each result overlay; no midgame after
  levels 1-2; `requestAd('midgame')` at the Next Level press after level 3 and after level 4;
  `requestAd('rewarded')` on the level-5 offer; no midgame on that same transition.
- **Pass:** `npm run portal:smoke -- --game water-sort --portal crazygames` exits 0; its JSON call log
  (parsed from the SDK's local-mode console output plus facade instrumentation) matches the sequence;
  the HAR contains no request outside `localhost` and `sdk.crazygames.com`.
- **Fail:** an SDK call before `init` resolves, a midgame during play or before level 3, a midgame and
  rewarded on one transition, or a foreign request.

### Scenario 2: Ads unavailable — Basic Launch, adblock (degraded)
- **Setup:** fake adapter scripted to fail every ad with `adsDisabled`, then with `adblock`.
- **Action:** complete 5 levels; open a fail overlay.
- **Expected:** each next level loads ≤ 500 ms after the failed request; the rewarded button is not
  rendered; nothing is granted; no message blames the player's adblocker.
- **Pass:** `npx vitest run tests/portal/ad-degraded.test.js` exits 0.
- **Fail:** a frozen transition, a visible rewarded button that does nothing, a granted reward, or an
  uncaught rejection.

### Scenario 3: Pause and resume mid-level on YouTube (recovery)
- **Setup:** YouTube build loaded with the ytgame stub.
- **Action:** play 3 moves; stub fires `onPause`; wait 10 s; stub fires `onResume`.
- **Expected:** the Phaser loop, input and audio stop on pause; a save is written on pause; the board
  is unchanged and playable after resume; no `visibilitychange` listener exists in the YouTube build.
- **Pass:** `tests/portal/lifecycle-bridge.test.js` and the YouTube smoke run exit 0.
- **Fail:** moves lost, audio during pause, or a Page Visibility listener registered.

### Scenario 4: Save data survives reload on YouTube
- **Setup:** YouTube build with the ytgame stub's persistent save.
- **Action:** complete level 3; reload.
- **Expected:** `loadData` is awaited before the first `saveData`; level 4 is the resume point; hint
  tokens and settings restored; no progress key written to `localStorage`.
- **Pass:** smoke run asserts resume point and an empty `mg:` localStorage namespace; payload < 64 KiB.
- **Fail:** progress lost, `saveData` before `loadData`, or progress in localStorage.

### Scenario 5: Bundle rejected by the checker
- **Setup:** fixtures that each break one rule (external URL, absolute path, oversized file, SW
  registration, share UI, QR code module, `navigator.language`, bad file name).
- **Action:** `npm run portal:check -- --dir <fixture> --portal <p> --json`.
- **Expected:** exit code 1 and a finding naming the rule and file.
- **Pass:** `npx vitest run tests/portal/check-bundle.test.js` exits 0 (one case per rule).
- **Fail:** any violating fixture exits 0.

### Scenario 6: CrazyGames SDK unreachable (degraded)
- **Setup:** smoke run with `--block-sdk` (route aborts `sdk.crazygames.com`).
- **Action:** load and play 2 levels.
- **Expected:** facade falls back to `none` within 5 s, game fully playable, `portal_error{stage:'init'}`
  logged.
- **Pass:** smoke exits 0 in that mode. **Fail:** load hangs or throws.

## 6. Architecture

### 6.1 Component Overview

| Component | Path | Responsibility | Talks to |
|---|---|---|---|
| Portal facade | `src/portal/portal.js` | The only module games import; binds the adapter chosen by `VITE_PORTAL`; no-ops for `none` | adapters, `shared/audio.js`, `shared/lifecycle.js` |
| Adapters | `src/portal/adapters/{none,fake,crazygames,youtube}.js` | Map the facade (§14) onto one SDK | the SDK global |
| Ad policy | `src/portal/ad-policy.js` | Pure: may a midgame be requested now? (in-play guard, 3-level session grace, rewarded-offered-this-transition) | facade |
| Rewarded offer | `src/portal/rewarded.js` | Renders the offer + equal "No thanks" in `RetryOverlay`; grants via `shared/hints.js` `addHintTokens(3)`; 3 grants/day cap | facade, hints, retry |
| Storage backend | `src/portal/storage-backend.js` | Installed via a new `shared/storage.js` `setStorageBackend({getItem,setItem,removeItem,keys})` (default localStorage) during `portal.init()`, before the game is constructed: SDK `data` module 1:1 per allow-listed `mg:` key (CrazyGames), in-memory + one `saveData` string (YouTube) | storage, adapter |
| Portal stubs | `src/portal/stubs/*.js` | No-op replacements aliased over `shared/share.js`, `shared/gameplay-share.js`, `shared/daily-share.js`, `shared/recorder.js` and `qrcode-generator` in portal builds | Vite alias |
| Level continuation | `src/portal/continuation.js` | Supplies generated level N > curated count via `shared/endless.js` (§1.1) | game `nextLevel()`, generator |
| Lifecycle bridge | `src/portal/lifecycle-bridge.js` | Routes portal pause/resume/audio to `shared/lifecycle.js` and `shared/audio.js`; in YouTube builds disables `visibilitychange` handlers and Phaser's own blur/visibility pausing | lifecycle, audio, Phaser config |
| Telemetry | `src/portal/telemetry.js` | Emits funnel events (§7.1) to `shared/analytics.js` and, in CrazyGames builds with `VITE_ANALYTICS=gameanalytics`, to GameAnalytics | analytics, adapter |
| Portal HTML transform | `vite.portal.config.js` plugin `portalStrip()` | Removes `data-portal-strip` elements, PWA links, SW registration, OG tags; injects the SDK `<script>` first in `<head>` | Vite |
| Packager | `scripts/portal-package.js` | Zips a portal build and writes `portal-manifest.json` | filesystem |
| Checker | `scripts/portal-check.js` | Enforces §3/§12 rules on a built bundle; JSON + exit code | filesystem |
| Smoke runner | `scripts/portal-smoke.js` + `tests/portal/smoke.spec.js` | Plays a bundle in Chromium with the real CrazyGames SDK, the ytgame stub or the fake adapter; records calls, HAR, screenshots, timings | Playwright |
| Store assets | `scripts/portal-assets.js` | Renders cover images and screenshots per portal aspect ratio from gameplay | Playwright, sharp |
| Game metadata | `portal/games.json` | Enabled games, per-game portal version, title, description, controls, asset specs | packager, checker, assets |
| CI step | `mobile-gaming-ci` step `portal-bundles` (declarative-config) | Builds, checks and archives every enabled bundle per push | Garage artifact store |

### 6.2 Data Flow

Midgame after level 4, CrazyGames build: the player completes the level → game calls
`portal.gameplayStop()` and shows `RetryOverlay` → player presses Next Level → `retry.js` `onNext`
awaits `portal.adBreak('level-complete')` → `ad-policy.js` sees `inPlay=false`,
`levelsCompletedThisSession=4 ≥ 3`, `rewardedOfferedThisTransition=false` → the adapter calls
`CrazyGames.SDK.ad.requestAd('midgame', {adStarted, adFinished, adError})` and the facade blocks
overlay input → `adStarted` mutes via `shared/audio.js` `suspendAudio()` → `adFinished` (or `adError`
with any code, including the SDK's silent cooldown) restores audio and resolves → telemetry emits
`ad_midgame{result}` → the game loads the next level and calls `portal.gameplayStart()`. In the
`none` build `adBreak` resolves `unavailable` synchronously and adds no delay.

### 6.3 Concurrency / Execution Model

Single-threaded browser main thread. One ad in flight at a time: a second `adBreak`/`rewarded`
while one is pending resolves `busy`. Every ad promise has a 30 s watchdog resolving `unavailable`
so a lost callback can never freeze a transition. Pause/resume routes through
`shared/lifecycle.js` `pause()`/`resume()`. The hint solver keeps its Web Worker on the site and
CrazyGames; YouTube builds run the solver on the main thread inside the existing hint request with
a 250 ms budget (YouTube "may decline" games using Web Workers).

### 6.4 Technology Decisions (Why X Over Y)

- **Build-time portal selection over runtime detection** — portals forbid foreign SDKs and YouTube
  forbids outbound requests; build-time selection lets Vite drop other adapters entirely and keeps
  each zip auditable. CrazyGames' SDK also throws on non-CrazyGames hosts (`disabled`).
- **Separate `vite.portal.config.js` single-entry build over reusing the site build** — the site
  build emits absolute `/` paths, a shared `assets/` for 13 games and `/sw.js`; a portal zip must be
  one game with `base: './'`.
- **`data-portal-strip` markup attributes over regex removal** — explicit and testable; the checker
  then asserts no back link, share button or manifest remains.
- **One ad break point in `shared/retry.js` over per-game ad calls** — all 13 games already use
  `RetryOverlay`; one hook serves every game.
- **Rewarded = +3 hint tokens over gameplay boosters** — `shared/hints.js` tokens exist, are
  game-agnostic, and keep levels beatable without ads (a CrazyGames rule); boosters would change
  solvability and need per-game generator work.
- **Adapter selection by Vite alias (locked, DN-2).** `@portal/adapter` resolves to
  `src/portal/adapters/<VITE_PORTAL>.js` in `vite.portal.config.js` and to `none.js` in `vite.config.js`.
  **Because:** `shared/retry.js` imports the facade, so the site compiles it too; an alias puts exactly one
  adapter in the graph. **Rejected:** `import.meta.env` branches over static imports (depends on
  tree-shaking). **Enforced by:** checker `sdk-foreign`/`sdk-missing` on every bundle and on `dist/`.
  **Revisit if:** one build ever needs two adapters.
- **Portal build entry (locked, DN-3).** `scripts/portal-build.js` parses `--game/--portal` and calls
  Vite `build()` with `vite.portal.config.js`: root = repo, single input `src/games/<game>/index.html`,
  `base: './'`, `outDir: release/<portal>/<game>`, then moves the emitted `src/games/<game>/index.html`
  to the bundle root as the site's `flattenSrcOutput()` does. **Because:** game pages link
  `../../styles/*.css`, which a game-rooted build cannot see. **Rejected:** `root: src/games/<game>`.
  **Enforced by:** unit test that `index.html` sits at the bundle root; checker `absolute-path`.
  **Revisit if:** a game loads assets by computed URL Vite cannot trace.
- **Smoke instrumentation and browser (locked, DN-4).** The facade appends every call to
  `window.__mgPortalLog` only when the URL carries `?mgTrace=1` — a runtime switch, so the smoke tests the
  exact release bundle. The smoke completes Water Sort levels by reading `window.__wsGame.state`, solving
  with `tests/solvers/water-sort-solver.js`, and calling `window.__wsGame.handleTubeTap(from)` then
  `(to)`. Chromium comes from `PORTAL_SMOKE_CHROMIUM` (a Nix `/nix/store/*/bin/chromium` on codinghome,
  where Playwright's bundled browser cannot launch) or from `npx playwright install chromium` in CI.
  **Rejected:** a separate trace build (tests a different artifact); the bench browser (Playwright
  1.59 there vs 1.61.1 resolved here; major/minor must match). **Enforced by:** smoke exit 2 with a
  named cause when no browser is available. **Revisit if:** bench moves to 1.61.
- **Share, recorder and QR code removed by alias (locked, DN-7).** Portal builds alias the share,
  gameplay-share, daily-share and recorder modules and `qrcode-generator` to `src/portal/stubs/`, and
  `shared/retry.js` hides its Share button when `portal.capabilities.share === false`. **Because:** these
  are rendered by JavaScript (RetryOverlay share, clipboard copy), which `data-portal-strip` markup
  cannot reach; removing the code satisfies YouTube's QR/clipboard/share bans statically.
  **Enforced by:** checker `share-ui`, `qr-code`, `clipboard`. **Revisit if:** a portal offers a
  sanctioned share API.
- **Ads only on WIN → Next, never on navigation (locked, DN-8).** HUD prev/next buttons
  (`water-sort/game.js` `btnNext`) and keyboard shortcuts never call `adBreak`. **Enforced by:**
  integration test that HUD next does not reach the adapter.
- **Inline `levels.json` as a module import in portal builds over `fetch`** — removes a runtime
  failure mode and a request from the YouTube CSP surface; size impact is kilobytes.
- **Fake adapter + ytgame stub as oracles over mocking SDK globals per test** — one recorded call
  log serves unit, integration and smoke tests; YouTube's real SDK is a no-op locally.
- **Bundles as Argo output artifacts in the existing Garage store over Forgejo releases** — the
  `ci-release-artifacts` bucket and `ci-release-artifact-repositories` ConfigMap already serve
  `mobile-gaming-ci`; Forgejo releases would need a CI write token.
- **GameAnalytics on CrazyGames only over first-party collector** — zero hosting, drop-off funnels
  out of the box (the Tschinkel report credits funnel analysis); CrazyGames permits external requests
  subject to the 20 s time-to-gameplay rule; YouTube forbids them, so YouTube relies on the Developer
  Portal Analytics tab.

### 6.5 Dependency Integration Contracts (per portal)

**CrazyGames SDK v3.** `<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js">` first in
`<head>`; `await CrazyGames.SDK.init()` on the loading screen before any other call. Environments:
`local` (localhost — ads replaced by an overlay, events logged to console), `crazygames`, `disabled`
(every call throws; adapter treats as `none`). Game module: `loadingStart`/`loadingStop` around boot
and level-data load; `gameplayStart` at each level start/resume (first call ends the initial-download
measurement); `gameplayStop` at every result overlay, menu and pause — not on tab blur;
`happytime()` only on a daily-challenge completion (sparing use required). Ads:
`ad.requestAd('midgame'|'rewarded', {adStarted, adFinished, adError})`; error codes `adsDisabled`,
`unfilled`, `adblock`, `adCooldown`, `other` all resolve `unavailable`; `ad.hasAdblock()` hides the
rewarded offer. Settings: `game.settings.muteAudio` + `addSettingsChangeListener` override audio.
Data: `data.getItem`/`setItem` (≤ 1 MB, debounced writes); the operator must enable "Progress Save"
at submission. Device: `user.systemInfo.device.type`.

**YouTube Playables (`ytgame`).** `<script src="https://www.youtube.com/game_api/v1">` before any game
code. `ytgame.game.firstFrameReady()` once the loading scene renders; `ytgame.game.gameReady()` when
the level is interactive (initial bundle measured to this call). `ytgame.system.onPause`/`onResume`
→ lifecycle bridge (save on pause, ≤ 64 KiB). `isAudioEnabled()` initial state +
`onAudioEnabledChange`. `await ytgame.game.loadData()` before any `saveData(string)` (< 3 MiB MUST,
< 500 KiB SHOULD; we cap at 64 KiB). `ytgame.engagement.sendScore({value})` with value = highest level
completed (must match the saved best). `ytgame.system.getLanguage()` only. Ads:
`ytgame.ads.requestInterstitialAd()` at the ad break point; `requestRewardedAd('hint-tokens')`
resolving `true` grants. Ads exist only in the YouTube mobile apps for eligible users; elsewhere they
resolve without showing, which the facade reports as `unavailable` for rewarded (button hidden when
`IN_PLAYABLES_ENV` is false).

### 6.6 Failure Isolation Between Systems

The portal SDK is the only external system. Every adapter call is wrapped: an exception or missing
global downgrades the facade to `none` for the session, records `portal_error`, and the game
continues ad-free. No game code awaits an SDK call without the watchdog. The site cannot be affected:
it compiles with `VITE_PORTAL=none`, which the checker run on `dist/` asserts contains no SDK URL.

## 7. Data Model

### 7.1 Core Entities

`portal/games.json` (committed; source of truth for what ships):

```json
{
  "schema": 1,
  "games": {
    "water-sort": {
      "enabled": ["crazygames", "youtube"],
      "version": "1.0.0",
      "title": "Water Sort",
      "description": "Pour colored water between tubes until every tube holds a single color.",
      "controls": { "mouse": "Click a tube, then the tube to pour into", "touch": "Tap a tube, then the tube to pour into", "keyboard": "1-9 and 0 select tubes, U undo, R restart, H hint" },
      "orientation": "any"
    }
  }
}
```

`portal-manifest.json` (generated into every zip): `{ game, portal, version, gitSha, builtAt,
files: [{ path, bytes, gzBytes, sha256 }], totalBytes, initialGzBytes, fileCount, checkerVersion }`.

Funnel event: `{ name, gameId, portal, levelId, ts, props }`, `name` ∈ `session_start`,
`level_start`, `level_complete`, `level_fail`, `level_abandon`, `hint_used`, `ad_midgame`
(props.result), `ad_rewarded_offer`, `ad_rewarded` (props.result), `portal_error`.

Portal save (locked, DN-5): an allow-list of `mg:` keys — level progress per game, hint tokens,
rewarded-grant counter, settings; replay/history keys excluded. CrazyGames stores each allow-listed key
1:1 in `SDK.data` (its API is localStorage-shaped). YouTube stores one string
`{ "v": 1, "data": { "<mg: key>": <value> } }` via `saveData`, capped at 64 KiB.

Keyboard (locked, DN-9): today Water Sort has only Ctrl+Z undo, Ctrl+R restart and Esc deselect
(`game.js` `handleKeyDown`); Phase 1 adds 1-9/0 tube selection, U undo, R restart without Ctrl (Ctrl+R
reloads the page outside an iframe) and H hint, keeps Ctrl+Z, and never `preventDefault`s Esc.
Enforced by cases in `tests/unit/water-sort-input.test.js`.

Bundle version (locked, DN-10): semver per game in `portal/games.json`, bumped in the commit that
changes a submitted game; zips are named `<game>-<portal>-<version>+<sha7>.zip`.

### 7.2 Source of Truth & Storage

`portal/games.json` and source live in git. Bundles are build outputs: `release/` is gitignored; CI
archives zips under `mobile-gaming-portal-bundles/v1/<sha>/` in the `ci-release-artifacts` Garage
bucket with a 90-day lifecycle rule. A bundle is reproducible from its `gitSha` by
`npm ci && npm run portal:release`. Player progress: localStorage on the site; the SDK `data` module
on CrazyGames (authoritative, cloud-synced for logged-in players); `saveData` on YouTube
(authoritative; localStorage unused for progress).

## 8. Pre-Flight Safety

### 8.1 Edge Case Catalog

- **EC-01: SDK script fails to load (blocked, offline).** Resolution: `init()` times out at 5 s;
  facade falls back to `none`; game playable; `portal_error{stage:'init'}` (Scenario 6).
- **EC-02: Ad callback never arrives.** Resolution: 30 s watchdog resolves `unavailable`; audio
  restored; next level loads.
- **EC-03: Rewarded ad closed early or errors.** Resolution: no grant; overlay shows "Ad not
  completed" for 2 s; the "No thanks" path continues as normal.
- **EC-04: Player presses Next repeatedly during an ad.** Resolution: overlay input blocked between
  request and finish; facade returns `busy`; exactly one level advance (unit-tested).
- **EC-05: Portal pause arrives during an ad.** Resolution: on ad finish the game stays paused until
  `onResume`; audio stays muted.
- **EC-06: Save payload too large.** Resolution: `storage-backend.js` serializes only allow-listed
  keys and refuses to write > 64 KiB, logging `portal_error{stage:'save-size'}`; unit test uses a
  2x fixture.
- **EC-07: `saveData` before `loadData` resolves (YouTube).** Resolution: backend queues writes until
  `loadData` settles; a `loadData` failure starts a fresh save and is logged, never blocks play.
- **EC-08: Zero-size viewport at load (YouTube Android, Test Suite).** Resolution: canvas sizing waits
  for a `resize` with `innerHeight > 0`; `firstFrameReady` still fires on the first rendered frame.
- **EC-09: Extreme aspect ratio (9:32, 32:9).** Resolution: Phaser `Scale.FIT` with centered
  letterbox; smoke screenshots at every reference size fail on scrollbars or clipped UI.
- **EC-10: Keyboard focus lost when iframe is clicked.** Resolution: canvas `tabindex=0`, focused on
  first pointerdown; key bindings on `window`; `Escape` never `preventDefault`ed.
- **EC-11: CrazyGames mute is on and player toggles in-game sound on.** Resolution: effective audio =
  `inGameSetting && !portalMuted && !adPlaying && !paused`; unit-tested truth table.
- **EC-12: Returning site player opens the CrazyGames build.** Resolution: none needed — different
  origin, separate storage; progress starts fresh.
- **EC-13: Rewarded farming.** Resolution: offer shown only on result overlays when tokens < 3; at most
  3 grants per day (`rewarded-grants` key in the save).

### 8.2 Failure Modes & Recovery

| Failure | Detection | Recovery | Data Safety |
|---|---|---|---|
| Portal QA rejects bundle | QA report (human relays) | File a bug bead quoting the report; add a checker rule if checkable; rebuild with bumped version | Previous approved version stays live |
| Checker false negative ships a violation | Portal QA or smoke HAR | Add checker rule + fixture before fixing the game | No player data involved |
| SDK API change breaks adapter | Smoke against real CrazyGames SDK in CI fails | Fix adapter to documented API; fake-adapter tests keep the game side green | Game degrades to ad-free (EC-01) |
| Basic Launch metrics below benchmark | CrazyGames dashboard (human) | Phase 4 drop-off fixes from funnel data; resubmit as allowed | None |
| More ads lower playtime | Playtime drops > 15% week over week after an ad change | Revert `ad-policy.js` constants (one commit), rebuild | None |
| Save corruption | Save round-trip unit tests; player reports | Payload carries `v`; unknown `v` or parse error starts fresh without overwriting until the first successful level | Prior portal save retained until overwritten by valid data |

### 8.3 Invariants (Must Always Hold)

- The `none` build contains no portal SDK reference and no ad UI.
- No reward is granted without the SDK success signal.
- Audio is never audible while an ad shows, the portal has muted, or the game is paused.
- No midgame is requested while `inPlay === true` or on a transition that offered a rewarded ad.
- Every bundle's `portal-manifest.json` `gitSha` equals the commit it was built from.
- A YouTube build contains no `visibilitychange` listener, `navigator.language` read, `localStorage`
  progress write, `new Worker`, clipboard write or QR module.

### 8.4 Rollback

Portals keep serving the last approved upload; rollback = the human re-uploads the prior bundle,
reproducible from its `gitSha` and retained 90 days in the artifact store. Source rollback is
`git revert`; tuning constants live in single files (`ad-policy.js`, `portal/games.json`).

### 8.5 Rollback Coordination

Repository and portals move independently: a portal serves its last approved bundle regardless of
`main`. The CI `portal-bundles` step is additive to `mobile-gaming-ci`; reverting its
declarative-config commit removes it without touching lint/unit/build/e2e.

## 9. Phasing

### Phase 0: Walking Skeleton — Water Sort on the real CrazyGames SDK
**Goal:** prove the whole path: portal build → real SDK → ad break → zip → checker → smoke run.
**Delivers:** `scripts/portal-build.js` + `vite.portal.config.js` single-game build (DN-3) with the
`@portal/adapter` alias (DN-2, site `vite.config.js` aliased to `none`); facade with `none`, `fake` and
`crazygames` adapters covering `init`, loading/gameplay lifecycle, `adBreak`, `rewarded`, and the
`?mgTrace=1` call log (DN-4); ad policy; the ad break hook on `RetryOverlay` WIN → Next only (DN-8);
`scripts/portal-package.js`; a first `scripts/portal-check.js` (size, file count, absolute-path,
external-URL, SDK rules); `scripts/portal-smoke.js` driving the real SDK in `local` mode. Because the
Phase 0 bundle must pass the checker, Phase 0 also carries the HTML half of `portalStrip()` (PWA
manifest link, apple/OG/twitter meta, service-worker registration), `publicDir: false` in the portal
config (the site's `public/` holds `sw.js`, `manifest.json`, `og/`, `_headers`, `_redirects`) and the
DN-7 share/recorder/QR stub aliases (decided in the graph review, 2026-12-06).
**Real dependency exercised:** the real CrazyGames SDK v3 from `sdk.crazygames.com`, in its `local`
environment on localhost (no account needed), re-runnable on demand without any portal upload.
**Does NOT include:** stripping site UI, storage backend, rewarded UI, YouTube, analytics, CI step,
other games.
**Exit criteria:** on one commit, `npm run portal:build -- --game water-sort --portal crazygames &&
npm run portal:check -- --game water-sort --portal crazygames && npm run portal:smoke -- --game
water-sort --portal crazygames` all exit 0 and the smoke JSON shows `init`, `loadingStop`,
`gameplayStart` and `requestAd('midgame')` after level 3.

### Phase 1: Water Sort CrazyGames-ready (Basic Launch submission + Full Implementation)
**Delivers:** `data-portal-strip` markup (back link, share button) and its removal; Share button hidden
in `RetryOverlay` and Water Sort's own `shareState()` clipboard path gated on
`portal.capabilities.share`; `levels.json` inlined; the remaining checker rules with fixtures
(Scenario 5, including the YouTube-only `navigator-language` fixture); level continuation (DN-1); rewarded
offer on the STUCK/FAIL `RetryOverlay` with equal "No thanks", video icon, 3/day cap (DN-6); mute wiring (`adStarted`, `settings.muteAudio`); storage backend on the
`data` module; `systemInfo` device detection and `user-select: none`; iOS `AudioContext.resume()` on
gesture; keyboard bindings (DN-9), mouse/touch and iframe focus fixes for Water Sort; full checker rule set (§14);
`docs/notes/portal-qa-crazygames.md` checklist (one row per requirement in the research doc, each
`auto` with its test or `human`); funnel telemetry into the local log; `portal/games.json`; store
assets from `scripts/portal-assets.js`; CI `portal-bundles` step archiving zips.
**Completion criteria (all on the same commit):** `npm test` green; `npm run portal:release` builds
and checks every enabled bundle; smoke passes Scenarios 1, 2, 5 and 6 for Water Sort/CrazyGames;
screenshots at 907x510, 1216x684, 821x462, 1366x768, 1920x1080, 800x450 and 1080x607 show no scrollbar
or clipped UI; QA checklist has no `fail`; the `mobile-gaming-ci` run on that commit shows
`portal-bundles` Succeeded with the zip in its outputs.
**Human steps (one-way):** create the CrazyGames developer account and complete billing onboarding
(required before submitting); upload, run the CrazyGames preview QA tool, enable Progress Save,
submit for Basic Launch; accept Full Launch terms when invited.
**Does NOT include:** YouTube (Phase 2), remote analytics (Phase 2), Bus Jam/Parking Escape (Phase 3).

### Phase 2: YouTube Playables adapter + remote analytics
**Delivers:** `youtube` adapter and ytgame stub; lifecycle bridge YouTube mode (no Page Visibility,
Phaser visibility pause off); `saveData`/`loadData` storage backend; main-thread hint solver in
YouTube builds; `getLanguage()` locale; zero-size-viewport start; any-aspect layout 9:32-32:9; YouTube
rules in the checker (file-name regex, < 30 MiB per file, ≤ 8000 files, no non-SDK URL, banned APIs);
`docs/notes/portal-qa-youtube.md`; Water Sort YouTube bundle; GameAnalytics sink for CrazyGames builds
behind `VITE_ANALYTICS=gameanalytics` with a non-blocking privacy notice and an ExternalSecret for its
keys.
**Completion criteria (same commit):** smoke passes Scenarios 3 and 4 with the ytgame stub; checker
passes the YouTube bundle; the bundle also passes Google's `playables_bundle_analyzer.py`; screenshots
at 9:32, 9:16, 1:1, 16:9 and 32:9 pass; `npm test` green.
**Human steps (one-way):** submit the Playables interest form and obtain portal access; IARC rating;
upload and run the Playables Test Suite; submit for review; create the GameAnalytics game and write its
keys to OpenBao by pipe.
**Does NOT include:** Bus Jam/Parking Escape.

### Phase 3: Bus Jam and Parking Escape on both portals
**Delivers:** Bus Jam hint tokens (wire `state.getHint` through `shared/hints.js` sessions); per-game
input/viewport fixes; both enabled in `portal/games.json`; store assets; 4 more bundles.
**Completion criteria (same commit):** smoke + checker pass for 6 bundles (3 games x 2 portals);
`npm test` green.
**Human steps:** upload/submit the four bundles.
**Does NOT include:** ad-density tuning from live data (Phase 4).

### Phase 4 (placeholder): Live iteration
Driven by portal data: drop-off fixes from GameAnalytics funnels, in-game feedback box, exclusivity
decision, Pull the Pin as fourth title. Decomposed only after Basic Launch data exists.

## 10. Testing Strategy & Quality Gates

### 10.1 Test Levels
- **Unit (Vitest, `tests/portal/`):** ad policy, facade busy/watchdog, rewarded grant/cap, audio truth
  table, storage backend allow-list/size/queueing, checker rules with fixtures, manifest generation.
- **Integration (Vitest + jsdom):** Water Sort with the fake adapter — level complete → Next →
  `adBreak` → next level; pause/resume preserves state; rewarded grant updates tokens.
- **End-to-end (Playwright, `tests/portal/smoke.spec.js`):** built bundle on a local static server with
  the real CrazyGames SDK, the ytgame stub, or the fake adapter; Scenarios 1-6; call log, HAR,
  screenshots, timings.
- **Regression:** existing `npm test` and `npm run test:e2e` stay green; the site build is unchanged by
  construction (`VITE_PORTAL=none`).

### 10.2 Quality Gates (Stop-Ship)
- `npm run portal:check` exit 0 for the bundle being uploaded.
- Smoke exit 0 for that game x portal.
- The portal QA checklist has no `fail` row.
- `npm test` green on the bundle's commit.

### 10.3 Test Oracle Access
**Oracle:** the real CrazyGames SDK in its `local` environment (served from localhost; logs every event
to the console and overlays ads), the fake adapter's recorded call log, and the ytgame stub for
YouTube. Command: `npm run portal:smoke -- --game <g> --portal <p> [--adapter fake] [--block-sdk]`.
Portal preview tools (CrazyGames preview QA tool, Playables Test Suite) are the final human gate, not
the oracle.

### 10.4 Inner-Loop Budget
**Per-change check (bounded to 3 minutes):** `npx vitest run tests/portal tests/unit/<game>*` (about
1 s today) plus `npm run portal:build -- --game <g> --portal <p> && npm run portal:check -- --game <g>
--portal <p>` (about 10 s; the full site build takes 5.2 s). **Full gate (release candidate and CI):**
`npm test`, `npm run portal:release`, and `npm run portal:smoke` for every enabled bundle.

## 11. Security & Threat Model

| Threat | Vector | Mitigation | Test |
|---|---|---|---|
| Reward farming | Script calls the grant without an ad | Grant only inside the SDK success path; 3/day cap | Unit: grant without success refused |
| Supply-chain injection via an extra script | Unreviewed third-party tag in a portal build | Checker allow-lists exactly the portal SDK origin (plus GameAnalytics on CrazyGames when enabled) | Fixture with an extra script fails |
| Credential leak | GameAnalytics keys committed or printed | Keys only via OpenBao → ExternalSecret → CI env; never in repo, argv or logs | Secret-scanner pre-commit hook; checker never prints env values |
| Save tampering | Player edits save payload | Accepted: single-player, no economy beyond hint tokens | N/A — no server trust |
| Policy breach voiding revenue | Leftover share/back links, foreign branding | `portalStrip()` + checker `external-url`/`share-ui` rules | Scenario 5 |

**Secrets:** only GameAnalytics keys (Phase 2), at OpenBao
`secret/ardenone-cluster/mobile-gaming/gameanalytics`, written by the operator via pipe, consumed by
CI through an ExternalSecret; never logged, echoed or committed. They are client-embedded in the
CrazyGames bundle by GameAnalytics' design.

## 12. Performance Budgets

| Metric | Budget | Reference Condition | How Measured |
|---|---|---|---|
| Bundle total size | ≤ 5 MB per game (CrazyGames 250 MB, YouTube 250 MiB) | Water Sort build | manifest `totalBytes`; checker |
| Initial download (gz) | ≤ 500 KB per game (existing budget; far under CG 20 MB mobile-homepage and YT 15 MiB SHOULD) | same | checker sums gz of the entry graph |
| Largest file | < 30 MiB hard; > 512 KiB raw is a checker warning (Phaser chunk ≈ 1.48 MB raw is accepted) | same | checker |
| File count | ≤ 50 per bundle | same | checker |
| Time to `gameplayStart`/`gameReady` | ≤ 3 s | Playwright, 4x CPU throttle, Fast 3G profile | smoke `timings.readyMs` |
| Frame rate during play | ≥ 50 fps median | 1280x720 desktop Chromium | smoke rAF sampler |
| Ad transition | next level visible ≤ 500 ms after the ad promise resolves | fake adapter | integration test timing |
| JS heap | ≤ 256 MB peak (YouTube MUST ≤ 512 MB) | smoke, 10 levels | `performance.memory` in Chromium |

## 13. Operations (Deploy, Migration, Monitoring)

### 13.1 Deployment & Configuration
Commands: `npm run portal:build -- --game <g> --portal <p>`, `npm run portal:check`,
`npm run portal:package`, `npm run portal:release` (all enabled bundles), `npm run portal:smoke`,
`npm run portal:assets`, `npm run portal:doctor`. CI (non-interactive): `mobile-gaming-ci` gains a
`portal-bundles` step after `build` that runs `npm ci && npm run portal:release` and archives
`release/*.zip` + manifests as output artifacts (repository key `mobile-gaming-portal-bundles-v1`,
bucket `ci-release-artifacts`, 90-day lifecycle rule); the change is made on
ardenone-cluster's `ci` lane (`declarative-config/k8s/ardenone-cluster/ci/` + `argo-events/ci-generic-sensor.yml`;
iad-ci is retired and `mobile-gaming-ci` is move-list row 60, not yet ported) and tracked on this repo's bead. Upload is human:
download the zip from the Argo UI run of the chosen commit (or rebuild locally), verify
`portal-manifest.json` `gitSha`, upload.

Human (one-way) steps, each its own `human` bead: CrazyGames account + billing onboarding; CrazyGames
Basic Launch submission (preview QA, Progress Save toggle, thumbnails); CrazyGames Full Launch
acceptance + exclusivity choice; YouTube Playables interest form + portal access; IARC rating +
Playables submission; GameAnalytics account + key provisioning.

### 13.2 Migration
Keep: the site build, storage key names, analytics log format. Reinterpret: `shared/storage.js` gains
a pluggable backend; on portals the backend is the portal save. Drop: nothing. No player data moves
between the site and portals (different origins).

### 13.3 Monitoring & Health
Health = portal dashboards (plays, average playtime, D1 retention, conversion, CTR, revenue) reviewed
by the operator, plus the CI `portal-bundles` status per push. Doctor entry point:
`npm run portal:doctor` prints, for each enabled game x portal, whether build, check and smoke pass,
as a JSON table (exit 1 if any fails).

## 14. API / Interface Design

Facade (`src/portal/portal.js`), the only portal import games use:

```js
init(): Promise<void>                        // never rejects; falls back to 'none' after 5 s
loadingStart(): void; loadingStop(): void     // CG loadingStart/Stop; YT firstFrameReady on first
gameReady(): void                             // YT gameReady; CG no-op
gameplayStart(): void; gameplayStop(): void
happyTime(): void
adBreak(reason: 'level-complete'): Promise<'shown'|'skipped-policy'|'unavailable'|'busy'>
rewarded(placement: 'hint-tokens'): Promise<'granted'|'not-completed'|'unavailable'|'busy'>
rewardedAvailable(): Promise<boolean>         // false on adsDisabled/adblock/not enrolled
onPause(cb): void; onResume(cb): void; onAudioChange(cb: (enabled: boolean) => void): void
reportScore(value: number): void
getLocale(): Promise<string>                  // YT getLanguage; CG systemInfo.locale; site navigator
capabilities: { ads: boolean, rewarded: boolean, cloudSave: boolean, score: boolean }
```

CLI (`scripts/portal-*.js`), each accepting `--game`, `--portal` (or `--dir`) and `--json`:
- `portal-check` exit codes: 0 pass, 1 rule violation(s), 2 usage error or build missing. JSON:
  `{ game, portal, pass, findings: [{ rule, severity, file, detail }] }`. Rules: `total-size`,
  `initial-size`, `file-size`, `file-count`, `file-name`, `absolute-path`, `external-url`,
  `extra-script-origin`, `sdk-missing`, `sdk-foreign`, `service-worker`, `pwa-manifest`, `share-ui`,
  `qr-code`, `clipboard`, `fullscreen-button`, `levels-fetch`, and YouTube-only `page-visibility`,
  `navigator-language`, `local-storage-progress`, `web-worker` (warning), `esc-prevent-default`.
  `external-url` counts only references that can request or navigate — HTML `src`/`href`/`srcset`,
  CSS `url()`, and JS `fetch`/XHR/`import()`/`script.src`/`window.open`/`location` string literals —
  never comments, license banners (Phaser carries about 1,559 license URLs) or XML namespace strings.
  `--rules a,b` restricts a run to named rules; the site `dist/` is checked only with
  `--rules sdk-missing,sdk-foreign`.
- `portal-smoke` exit codes: 0 pass, 1 scenario failed, 2 environment (browser or SDK unreachable
  without `--block-sdk`). JSON: `{ calls, har, screenshots, timings, scenarios: {id: 'pass'|'fail'} }`.
- `portal-package` writes `release/<game>-<portal>-<version>+<sha7>.zip` and prints its path.

Human error surface: one line per finding, `RULE file: detail`, then a summary line.

## 15. Risk Register & Plan B

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Basic Launch metrics fall below CrazyGames benchmarks (crowded genre) | Medium | High | Three games, store art for CTR, generator content for playtime; Pull the Pin as fourth |
| R2 | YouTube Playables access/revenue never granted (invite + pilot) | High | Medium | CrazyGames path is independent; YouTube bundle stays ready |
| R3 | CrazyGames rejects as "unoriginal" (clone genre) | Medium | High | Original art, name and level generator; QA feedback loop; Pull the Pin fallback |
| R4 | SDK behavior differs between `local` and production | Medium | Medium | Fake-adapter contract tests + human preview QA before submission |
| R5 | More ads lower playtime and ranking | Medium | Medium | Policy constants in one file; Phase 4 tunes from data |
| R6 | Playwright cannot launch bundled Chromium on codinghome (NixOS) | Known | Low | Use `ws://bench:3001/` or a Nix Chromium `executablePath`; CI uses the Playwright image |
| R7 | Phaser's own visibility handling trips YouTube's Page Visibility rule | Medium | Medium | Disable it in YouTube builds; checker `page-visibility` rule scans the vendor chunk too |

**Plan B:** if the CrazyGames SDK's `local` environment cannot be driven headlessly (the riskiest
Phase 0 assumption), the smoke oracle runs the fake adapter for scripted flows, and one headed run on
bench with the real SDK records its console call log as a fixture that the fake adapter replays.

## 16. Open Questions

1. **CrazyGames time-based exclusivity (+50% for 2 months after Full Launch).** — Owner: operator.
   Resolve by: Full Launch invitation (Phase 1 human step). Impact: revenue only; the build does not
   change. Note: exclusivity covers "browser gaming websites"; whether YouTube Playables counts is not
   stated by CrazyGames and must be confirmed with them before signing.
2. **YouTube Playables access and monetization for this channel.** — Owner: operator. Resolve by:
   Phase 2 human step. Impact: Phase 2 ships a certified-ready bundle either way; ads resolve
   `unavailable` until enrolled.

All engineering forks are decided in the body above; these two are external commercial outcomes.

## 17. Revision History

| Date | Change | Author |
|------|--------|--------|
| 2026-12-06 | Initial draft generated from brief; repository inventory and primary-source portal research. | plan-author (mobgame-a2385ef4) |
| 2026-12-06 | plan-review `--lock all`: locked DN-1..DN-10 (content continuation, adapter alias, build entry, smoke instrumentation, storage backend, rewarded surface, share/QR stubs, ad trigger surface, keyboard, version scheme); corrected two false claims. | plan-review (mobgame-a2385ef4) |
| 2026-12-06 | Graph review after decomposition: HTML strip, `publicDir: false` and share stubs moved into Phase 0 so its bundle can pass the checker; `external-url` scope and `--rules` defined (§14). | plan-to-bead (mobgame-a2385ef4) |
