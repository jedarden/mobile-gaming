# Plan Review: Portal Publishing — Water Sort, Bus Jam and Parking Escape on CrazyGames and YouTube Playables

**Verdict (as drafted):** NOT READY — Cap C5 (one false load-bearing claim), remedied by DN-1
**Verdict (after `--lock all`, re-checked below):** READY
**Plan:** `docs/plan/plan.md` @ uncommitted draft on `8f2c203` (2026-11-01) · **Type:** Integration · **Code exists:** yes (games exist; no portal code) · **Lines:** 641
**Reviewed:** 2026-12-06 by plan-review 2.1 (owning bead `mobgame-a2385ef4`)

The draft decides the hard things well — build-time adapter selection, one ad break point, a Phase 0
through the real CrazyGames SDK, a non-production oracle — but it states that the chosen games'
content "does not run out" because each has a level generator. In the code, no game wires
`shared/endless.js`; Water Sort stops at its 30 `levels.json` levels and Parking Escape at 13
(`nextLevel()` is a no-op at the end). Average playtime is the first CrazyGames Basic Launch metric,
so this is load-bearing (C5). The fix is a decision, not a rewrite (DN-1). Eight further forks sit on
the Phase 0-1 path and would each have forced a worker to make a design call; all have proposed
decisions below. Answering them makes the plan decomposable without an ADR.

**Next action:** `/plan-review --lock all` (applied in the same session; see "Post-lock re-check").

---

## 1. Decide these now

### DN-1 · Content continuation after the curated levels — FALSE CLAIM · stakes H · first needed: Phase 1
**Where:** `plan.md:56` · **Plan says:** "each has a solvable-level generator, so content does not run out"
**Why it matters:** a player who finishes Water Sort level 30 (or Parking Escape level 13) hits a dead
Next button; playtime and D1 retention cap exactly where the strongest players are; YouTube also
requires an explicit end-of-content message.
**Proposed decision:** portal builds continue past the last curated level with generated levels from
the game's `generator.js` through `shared/endless.js` `createEndlessSession`, seeded by level index
(deterministic: level N is the same for every player), difficulty at the hardest curated tier; the HUD
shows "Level N" without a total. **Because:** generators and their solvability validators exist and are
tested (`npm run test:levels`). **Rejected:** concatenating `levels/` files into `levels.json` (finite;
Parking Escape would reach 74 and stop again). **Enforced by:** integration test "after the last curated
level, Next loads a solvable generated level" per game; smoke completes curated-last → generated-first.
**Revisit if:** generated-level drop-off in funnels exceeds curated-level drop-off by > 2x.

### DN-2 · Adapter selection mechanism — UNNOTICED · stakes H · first needed: Phase 0
**Where:** `plan.md:` §6.4 "build-time selection" · **Plan says:** `VITE_PORTAL` selects, but not how.
**Why it matters:** `shared/retry.js` will import the facade, so the *site* build compiles it too; a
runtime `switch` with static imports leaves every adapter (and SDK URLs) in the site bundle.
**Proposed decision:** a Vite `resolve.alias` `@portal/adapter` → `src/portal/adapters/<VITE_PORTAL>.js`,
set in `vite.portal.config.js` and to `none.js` in `vite.config.js`. **Because:** only one adapter module
enters the graph. **Rejected:** `if (import.meta.env.VITE_PORTAL === …)` branches (relies on
tree-shaking side-effect analysis). **Enforced by:** checker `sdk-foreign` + `sdk-missing` on every
bundle and `sdk-foreign` on `dist/` in the portal unit tests. **Revisit if:** a portal needs two adapters.

### DN-3 · Portal build entry and output layout — UNNOTICED · stakes M · first needed: Phase 0
**Plan says:** `npm run portal:build -- --game --portal`, output `release/<portal>/<game>/`; no mechanism.
**Proposed decision:** `scripts/portal-build.js` parses flags and calls Vite's `build()` with
`vite.portal.config.js` (root = repo, single input `src/games/<game>/index.html`, `base: './'`,
`outDir: release/<portal>/<game>`), then flattens `src/games/<game>/index.html` to the bundle root as
the site's `flattenSrcOutput()` does. **Because:** reuses the proven flatten logic; the game's
`../../styles/*.css` links keep resolving. **Rejected:** `root: src/games/<game>` (CSS outside root).
**Enforced by:** checker `absolute-path` + `sdk-missing`; unit test that `index.html` is at bundle root.
**Revisit if:** a game gains assets Vite cannot see (fetched by computed URL).

### DN-4 · Smoke instrumentation, level driving and browser — UNNOTICED · stakes M · first needed: Phase 0
**Proposed decision:** the facade records every call into `window.__mgPortalLog` only when the page URL
has `?mgTrace=1` (runtime, so the smoke tests the exact release bundle); the smoke completes levels by
reading `window.__wsGame.state`, computing moves with `tests/solvers/water-sort-solver.js`, and calling
`handleTubeTap(from)`/`handleTubeTap(to)`; Chromium comes from `PORTAL_SMOKE_CHROMIUM` (a Nix
`/nix/store/*/bin/chromium` on codinghome) or Playwright's own in CI after `npx playwright install
chromium`. **Because:** bundled Chromium cannot launch on codinghome; bench serves Playwright 1.59 and
the repo resolves 1.61.1 (major/minor must match). **Rejected:** a separate trace build (tests a
different artifact); bench remote browser (version mismatch). **Enforced by:** smoke exit 2 with a
clear message when no browser is available. **Revisit if:** bench upgrades to 1.61.

### DN-5 · Storage backend swap and init ordering — UNNOTICED · stakes H · first needed: Phase 1
**Proposed decision:** `shared/storage.js` gains `setStorageBackend({getItem,setItem,removeItem,keys})`
(default localStorage); each portal game entry awaits `portal.init()` (which installs the backend and,
on YouTube, awaits `loadData`) before constructing the game. CrazyGames maps each allow-listed `mg:`
key 1:1 onto `SDK.data` (it is localStorage-shaped); YouTube serializes the allow-list into one string.
**Because:** `hints.js` and others construct their own `StorageManager`; a module-level backend reaches
them all. **Rejected:** one `mg:save` blob on CrazyGames (needless; the data module already is a KV).
**Enforced by:** storage-backend unit tests; Scenario 4. **Revisit if:** a key needs portal-specific
semantics.

### DN-6 · Where the rewarded offer appears — ASSERTED · stakes M · first needed: Phase 1
**Plan says:** "shown only on the level result overlay" — but a rewarded offer suppresses the midgame
on that transition, so offering it on the WIN overlay would remove most midgames.
**Proposed decision:** offer only on the STUCK/FAIL `RetryOverlay`, beside its existing hint path,
when tokens < 3; never on WIN. **Because:** hints help exactly there; WIN → Next stays the midgame
slot. **Enforced by:** ad-policy test "WIN overlay never renders rewarded". **Revisit if:** rewarded
take-rate < 2% of fail overlays after 30 days.

### DN-7 · Share, recorder and QR code in portal builds — UNNOTICED · stakes M · first needed: Phase 1
**Proposed decision:** `vite.portal.config.js` aliases `shared/share.js`, `shared/gameplay-share.js`,
`shared/daily-share.js`, `shared/recorder.js` and `qrcode-generator` to no-op stubs in
`src/portal/stubs/`; `retry.js` hides the Share button when `portal.capabilities.share === false`.
**Because:** these are JS-rendered (RetryOverlay share button, clipboard copy) — `data-portal-strip`
markup cannot reach them; removing the code also satisfies YouTube's QR/clipboard bans statically.
**Enforced by:** checker `share-ui`/`qr-code`/`clipboard` greps of the bundle. **Revisit if:** a portal
offers a sanctioned share API.

### DN-8 · Ad trigger surface vs. navigation buttons — UNNOTICED · stakes M · first needed: Phase 0
**Proposed decision:** only `RetryOverlay` WIN → "Next Level" calls `adBreak`; the HUD prev/next
buttons (`water-sort/game.js:296`) and keyboard shortcuts never do (CrazyGames: never on navigation).
**Enforced by:** integration test that HUD next does not call `adBreak`.

### DN-9 · Desktop keyboard controls — FALSE CLAIM (minor) · stakes L · first needed: Phase 1
**Where:** `plan.md:331` example `"keyboard": "1-9 select tubes, U undo, H hint"` · actual
(`water-sort/game.js:793`): Ctrl+Z undo, Ctrl+R restart, Esc deselect; no tube selection.
**Proposed decision:** Phase 1 adds 1-9/0 tube selection, U undo, R restart (no Ctrl — Ctrl+R reloads
outside iframes), H hint; keep Ctrl+Z; Esc never `preventDefault`ed. **Enforced by:**
`tests/unit/water-sort-input.test.js` cases.

### DN-10 · Bundle version scheme — ASSERTED · stakes L · first needed: Phase 1
**Proposed decision:** semver per game in `portal/games.json`, bumped in the commit that changes a
submitted game; zip named `<game>-<portal>-<version>+<sha7>.zip`. **Enforced by:** packager unit test.

## 2. First questions an implementer hits (dry run)

**Phase 0 walk.** I create `vite.portal.config.js` — how does it select the adapter so the site build
stays clean? (→ DN-2). Where does `index.html` land when the input is under `src/games/`? (→ DN-3).
I wire `adBreak` into `retry.js` — which buttons? (→ DN-8). I write `portal-smoke.js` — how do I
finish levels and see SDK calls, and which Chromium? (→ DN-4). Can I reach the SDK? (R6 verified).
**Riskiest later phase (1).** Storage swap ordering (→ DN-5); rewarded placement vs. midgame rule
(→ DN-6); share button lives in JS (→ DN-7); playtime past level 30 (→ DN-1).
**Fleet test:** passes after DN-1..DN-10 are locked; remaining design-call work is human (accounts,
submissions, exclusivity) and is named as `human` beads.

## 3. Reality check & contradictions

| # | Claim | Where | Result | Note |
|---|---|---|---|---|
| R1 | Generators mean content does not run out | `plan.md:56` | **FALSE** | no game imports `shared/endless.js`; `nextLevel()` stops at `levels.length-1` → DN-1 |
| R2 | Water Sort keyboard 1-9/U/H | `plan.md:331` | **FALSE** | `game.js:793` → DN-9 |
| R3 | All 13 games use `RetryOverlay` | §6.4 | VERIFIED | `grep createRetryOverlay src/games/*/game.js` = 13 |
| R4 | `shared/hints.js` exposes `addHintTokens`; `audio.js` `suspendAudio`; `lifecycle.js` `pause/resume` | §6.1-6.2 | VERIFIED | `grep export` |
| R5 | `ci-release-artifact-repositories` serves `mobile-gaming-ci` from Garage `ci-release-artifacts` | §6.4 | VERIFIED | `declarative-config/k8s/iad-ci/argo-workflows/ci-release-artifact-store.yml:104` |
| R6 | CrazyGames SDK reachable from codinghome | §9 Phase 0 | VERIFIED | `curl -sI` → 200; CI egress UNVERIFIABLE-FROM-HERE (CI already reaches npm/git) |
| R7 | Per-game initial JS ≈ 338-343 KB gz; build ≈ 5 s | §1.1, §10.4 | VERIFIED | `node scripts/check-bundle-size.js`; `vite build` 5.2 s |
| R8 | Water Sort unit tests ≈ 1 s | §10.4 | VERIFIED | 7 files, 138 tests, 1.15 s |

**Contradictions:** `plan.md:345` (one CrazyGames `data` key `mg:save`) vs. §6.1 storage backend
mapping → resolved by DN-5 (per-key). §3 rewarded "only on the level result overlay" vs. midgame
exclusivity per transition → DN-6.
**Freshness:** dated 2026-12-06; revision history present.

## 4. Safety caps

| Cap | Result | Evidence |
|---|---|---|
| C1 observable acceptance | pass | Scenarios 1-6 with commands |
| C2 destructive steps | n/a | no destructive step; portal uploads are human and re-uploadable |
| C3 first slice through riskiest dependency | pass | Phase 0 uses the real CrazyGames SDK in `local` env |
| C4 no high-stakes open fork on P0-1 | pass after lock | DN-2, DN-5 locked |
| C5 load-bearing claims hold | **TRIPPED (draft)** → pass after lock | R1, R2 |
| C6 house rules | pass | CI via declarative-config Argo; no Job/CronJob/GHA; secrets by OpenBao reference |
| C7 secrets / untrusted input | pass | §11 |
| C8 compound | pass | Integration only; Poki, runners held with gates |
| C9 non-production oracle | pass | SDK `local` env + fake adapter + ytgame stub |
| C10 navigability | pass | 641 lines |

## 5. Structural gaps that apply

- None beyond the DNs. Phase completion criteria, edge cases, invariants, rollback, oracle and
  inner-loop budget are present.

## 6. What this plan gets right

- Every portal rule from primary docs is turned into a checker rule name (§14), so QA is mechanical.
- One ad break point in shared code serves all 13 games — no per-game ad sprinkling.
- Phase 0 goes through the real SDK in a mode that needs no account and no upload.
- Human one-way steps are enumerated per phase, ready to become `human` beads.

## Appendix A — Decision ledger (abridged)

| # | Fork (catalog §) | State | Stakes | First | Note |
|---|---|---|---|---|---|
| 1 | Deployment unit (1.2) | LOCKED | H | P0 | one zip per game x portal |
| 2 | Build & CI path (1.4) | LOCKED | M | P1 | `portal-bundles` step in `mobile-gaming-ci` |
| 3 | Versioning (1.5) | ASSERTED → DN-10 | L | P1 | |
| 4 | Source of truth (2.1) | LOCKED | H | P1 | portal save authoritative on portals |
| 5 | Schema evolution (2.3) | LOCKED | M | P1 | save payload `v: 1` |
| 6 | Failure policy per dependency (3.4) | LOCKED | H | P0 | fall back to `none` |
| 7 | Timeouts (3.5) | LOCKED | M | P0 | 5 s init, 30 s ad watchdog |
| 8 | Startup ordering (3.8) | UNNOTICED → DN-5 | H | P1 | |
| 9 | Surface shape (4.2) / error model (4.3) | LOCKED | H | P0 | §14 exit codes + JSON |
| 10 | Secrets (5.3) | LOCKED | H | P2 | OpenBao path + ExternalSecret |
| 11 | First ship unit (6.1) | LOCKED | H | P0 | |
| 12 | Human gates (6.8) | LOCKED | H | P1-2 | §13.1 list |
| 13 | Oracle access (6.10) | LOCKED | H | P0 | |
| 14 | Inner loop (6.14) | LOCKED | M | P0 | 3 min |
| 15 | Adapter selection | UNNOTICED → DN-2 | H | P0 | |
| 16 | Content continuation | FALSE → DN-1 | H | P1 | |

## Post-lock re-check (2026-12-06)

`--lock all` wrote DN-1..DN-10 into their home sections (§1.1, §6.1, §6.4, §7.1, §9, §14) and fixed
R1/R2 at the source lines. Re-check: C5 pass (claim now describes the planned continuation, not
existing behavior); no DEFER/SHADOW hits from `find-forks.sh`; Open Questions unchanged (two external
commercial outcomes, each with owner and gate). **Verdict: READY.**
