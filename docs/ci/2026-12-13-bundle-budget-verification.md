# Bundle-budget verification — 2026-12-13

Bounded clean-archive verification of the JavaScript bundle budgets (bead
`mobgame-d4ee55e5`, re-scope of `mobgame-c80bddb3` under parent
`mobgame-92c7dd90`). Two runs against commit `c3a1ea7` — the commit that also
removes 67 tracked generated verification logs and adds the
`--until <stage>` bound to `scripts/local-ci-verify.sh`:

1. `scripts/local-ci-verify.sh --until bundle-size HEAD` — exit **0**, total
   wall time 79s, extraction removed on success.
2. `scripts/definition-of-done.sh --fast` inside a fresh `git archive`
   extraction of the same commit — exit **0** (this is the repo's own
   definition of done minus E2E).

Both runs extract a pristine `git archive` of `HEAD` and never touch the
working tree, so the permanently dirty shared checkout (staged bead
checkpoints, sibling in-flight edits) cannot influence the result.

E2E (`playwright-install`, `e2e`) is excluded from this bounded run as a
documented host limitation (plan R6: Playwright's bundled Chromium cannot
launch on codinghome). E2E remains CI's job; the live green run to cite is
still `mobile-gaming-ci-manual-kmtzc` (2026-10-24, see
[2026-10-11-workflow-verification.md](2026-10-11-workflow-verification.md)).

## Observed sizes vs budgets

Enforced by the single gate `npm run test:bundle-size`
(`scripts/check-bundle-size.js`); pinned by
`tests/unit/check-bundle-size.test.js`.

| Metric | Observed | Budget | Margin |
| --- | --- | --- | --- |
| Total generated JavaScript (uncompressed, incl. Phaser/Three.js vendor chunks) | 2426.7KB | 3000KB | 573.3KB |
| Worst per-game initial JavaScript (gzip): water-sort (2D) | 378.5KB | 500KB | 121.5KB |
| Worst per-game initial JavaScript (gzip): crowd-runner (3D) | 155.5KB | 500KB | 344.5KB |
| Total generated CSS (uncompressed) | 48.4KB | 150KB | 101.6KB |

All 13 games are under the 500KB gzipped initial-JS budget:

| Game | Type | Initial JS (gzip) | Budget |
| --- | --- | --- | --- |
| water-sort | 2D | 378.5KB | 500KB |
| pull-the-pin | 2D | 378.1KB | 500KB |
| parking-escape | 2D | 375.3KB | 500KB |
| bus-jam | 2D | 361.0KB | 500KB |
| brain-teaser | 2D | 358.7KB | 500KB |
| merge-games | 2D | 356.2KB | 500KB |
| satisfying-asmr | 2D | 355.4KB | 500KB |
| save-the-character | 2D | 352.3KB | 500KB |
| crowd-runner | 3D | 155.5KB | 500KB |
| jelly-shift | 3D | 155.0KB | 500KB |
| bridge-race | 3D | 153.2KB | 500KB |
| makeover-run | 3D | 153.2KB | 500KB |
| giant-runner | 3D | 150.7KB | 500KB |

## Stage summary — bounded clean-archive run

`scripts/local-ci-verify.sh --until bundle-size HEAD` — stops after the
`bundle-size` stage; skipped stages are listed in the table.

| Stage | Command | Exit | Time |
| --- | --- | --- | --- |
| install | `npm ci` | 0 | 3s |
| lint | `npm run lint` | 0 | 3s — 0 errors, 81 pre-existing warnings |
| scaffold-lint | argo scaffold lint checks (no console.log in game logic, 7 files/game, ≥3 levels) | 0 | 0s |
| unit | `npm test` | 0 | 57s — 142 files, 5610 tests passed |
| levels | `npm run test:levels -- --count 5` | 0 | 11s — schema 330 passed / 0 failed; generator tiers batch-validated |
| build | `npm run build` | 0 | 4s |
| bundle-size | `npm run test:bundle-size` | 0 | 1s |
| playwright-install | `npx playwright install chromium` | skipped (`--until bundle-size`) | — |
| e2e | `npm run test:e2e` | skipped (`--until bundle-size`) | — |

The definition-of-done run (`scripts/definition-of-done.sh --fast`) covers
the same six gates (install, lint, unit, levels, build, bundle budgets) and
exits 0 on the same commit.

## Rerunning this verification on a future CI failure

From any checkout of the repository:

```bash
# Acceptance subset in a pristine archive of HEAD: install → lint →
# scaffold-lint → unit → levels → build → bundle-size, then stop.
scripts/local-ci-verify.sh --until bundle-size HEAD

# Same bound via the environment fallback:
MG_VERIFY_MAX_STAGE=bundle-size scripts/local-ci-verify.sh

# Full pipeline including E2E (needs a Chromium that can launch — CI,
# or a host that is not codinghome):
scripts/local-ci-verify.sh HEAD

# Verify an older revision instead of HEAD:
scripts/local-ci-verify.sh --until bundle-size <commit-or-ref>

# Working-tree quick gate (not a clean archive; runs in the current tree):
scripts/definition-of-done.sh --fast
```

Notes:

- `local-ci-verify.sh` always builds from `git archive <ref>` into a `mktemp`
  directory — never the working tree — so a dirty shared checkout cannot
  change the outcome. It stops at the first failing stage, prints this same
  summary table, removes the extraction on success, and retains it on failure
  with per-stage logs under `<extraction>/logs/` (the failure output names
  the retained path).
- `--until` accepts any stage name: `install lint scaffold-lint unit levels
  build bundle-size playwright-install e2e`. An unknown name fails fast with
  exit 2 and usage before anything is extracted.
- If `npm run test:bundle-size` fails, its report names every over-budget
  metric with the offending assets — fix the game chunk or vendor split, then
  rerun the bounded command above before pushing.

## Update (2026-12-13, later): gate integrity checks — bead `mobgame-c80bddb3`

The same day, the gate was hardened against failing *silently* rather than
failing honestly: `scripts/check-bundle-size.js` previously skipped any
HTML-referenced chunk missing from `dist/assets` and passed a game whose
entry HTML referenced no JavaScript at all (total 0 ≤ budget = green). The
gate now also exits 1 on build-output integrity problems:

- a game entry (`dist/<game>/index.html`) missing or unreadable;
- a game entry whose initial graph references no JavaScript;
- an HTML-referenced chunk that `dist/assets` does not contain (covers a
  chunk Vite failed to emit and a gzip-unreadable asset, both previously
  deducted from the total instead of flagged).

Healthy builds are unaffected — the sizes in the tables above were
re-observed identical after the change. The exact acceptance/rejection
decisions are pinned by `tests/unit/check-bundle-size.test.js`
(`evaluateBudgets` describes), which also pins the gate's game list against
the live `src/games/` directory, so a newly added game directory cannot
ship without entering the budgets.
