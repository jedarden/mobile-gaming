# Operator-paused phone tests — December 12, 2026

**The operator stopped both phones at 23:45 ET. No further game test or Merge Games phone recheck will run tonight without the operator’s instruction. Another agent takes the phones.** The `interrupted` night state is deliberate and is not a defect. `mobgame-8a2a8b1a` remains open.

10/26 planned device/game combinations completed at least 900 seconds of soak. 9 reached the end of the remaining measurement steps. Samsung Giant Runner completed its soak but timed out in layout measurement before the stop. Jelly Shift was interrupted on both phones; seven other games per phone were not started in the long run. Earlier short pilots are kept below and do not count as soak coverage.

Peak battery temperature in the long-run records was **38.6°C**. No online runtime/console error was recorded in the ten completed soaks. This does not certify every gameplay or layout check.

The long runs used a local production archive of `89b06ee28ed4b7838bc94bd9244957cc0aa130f8`. Rows show the exact tested source and phone Chrome version. The latest implemented Merge renderer/restore fixes are at `45baf74e2bb4374bf63ef658178550d17f5a8fe6`; their physical recheck remains undone.

| Game | Phone | Chrome | Tested source | Long-run coverage | First / repeat ready ms | Page RAF fps range | Heap Δ MiB | Max °C |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| brain-teaser | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | 900.8s / measured | 1277 / 1429 | 88.8–90.0 | -2.0 | 35.1 |
| bridge-race | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | 900.9s / measured | 1574 / 1394 | 89.2–90.0 | -1.9 | 35.4 |
| bus-jam | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | 901.0s / measured | 2031 / 1778 | 81.0–89.0 | +8.0 | 36.2 |
| crowd-runner | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | 900.8s / measured | 2261 / 2100 | 72.1–89.9 | +2.9 | 36.2 |
| giant-runner | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | 901.0s / layout timeout | 1749 / 1717 | 78.4–90.0 | +92.1 | 35.6 |
| jelly-shift | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | operator-interrupted | 1894 / 1745 | — | — | 34.8 |
| makeover-run | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1913 / 1632 | — | — | 32.9 |
| merge-games | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1552 / 1663 | — | — | 33 |
| parking-escape | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1512 / 1522 | — | — | 33.1 |
| pull-the-pin | SM-A166U1 | Chrome/158.0.8127.107 | 89b06ee28ed4 | not started; pilot only | 1882 / 1554 | — | — | 33.5 |
| satisfying-asmr | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1704 / 1253 | — | — | 33.2 |
| save-the-character | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1544 / 1576 | — | — | 33.3 |
| water-sort | SM-A166U1 | Chrome/158.0.8127.107 | f1da015254f0 | not started; pilot only | 1526 / 1747 | — | — | 33.2 |
| brain-teaser | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | 900.7s / measured | 1123 / 1325 | 90.2–90.5 | +6.3 | 35.6 |
| bridge-race | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | 901.7s / measured | 1353 / 1204 | 90.3–90.5 | -4.5 | 36.1 |
| bus-jam | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | 900.9s / measured | 1495 / 1303 | 90.3–90.6 | +0.7 | 38.1 |
| crowd-runner | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | 900.9s / measured | 1647 / 1260 | 60.3–77.0 | +2.0 | 38.6 |
| giant-runner | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | 900.9s / measured | 1364 / 1252 | 60.1–70.0 | +117.9 | 36.3 |
| jelly-shift | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | operator-interrupted | 1507 / 1207 | — | — | 33.7 |
| makeover-run | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1506 / 1298 | — | — | 31.1 |
| merge-games | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1323 / 1449 | — | — | 31.3 |
| parking-escape | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1218 / 1430 | — | — | 31.3 |
| pull-the-pin | Pixel 6 | Chrome/159.0.8154.58 | 89b06ee28ed4 | not started; pilot only | 1384 / 1112 | — | — | 31.1 |
| satisfying-asmr | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1360 / 1165 | — | — | 31.5 |
| save-the-character | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1392 / 1294 | — | — | 31.6 |
| water-sort | Pixel 6 | Chrome/159.0.8154.58 | f1da015254f0 | not started; pilot only | 1154 / 1392 | — | — | 32.5 |

## Findings and remaining work

- Giant Runner heap grew by about **92.1 MiB on Samsung** and **117.9 MiB on Pixel** over 15 minutes, with sustained growth across minute samples. `mobgame-5767a41d` records both series and the render-resource lifecycle lead. Heap delta alone is not a proven leak diagnosis.
- `mobgame-7c7b0361` records undersized controls across the shared shells; the 44 CSS px measurement threshold remains unchanged. Canvas internal target bounds remain a coverage gap.
- Samsung Giant Runner’s later `Runtime.evaluate timeout` occurred before the operator stop. Its remaining layout/audio/offline checks need verification; the timeout is not classified as an app crash.
- Jelly Shift needs a full soak and remaining checks on each phone. Makeover Run, Merge Games, Parking Escape, Pull the Pin, Satisfying ASMR, Save the Character and Water Sort need their long runs on both phones. Fixed Merge Games also needs physical verification of the new source.
- Pushed fixes cover Bus Jam startup, hidden dialogs consuming board space, Pull the Pin shell/canvas fit, Jelly Shift header navigation and production prefetch, vibration before activation, and Merge Games labels/state restoration. The fixed Merge renderer uses an explicit Canvas renderer. Its startup/drag/reload production browser regression passed; no physical success is claimed for that fix.

## Verification and handoff

- Full required gate on the exact Merge fix commit exited **0**: 142 unit files, 5,610 tests, 24 Chromium E2E tests, plus level validation, production build and bundle budgets. A prior gate attempt exited 143 and was retained as interrupted evidence, not a pass. No checks were rerun for this evidence-only update.
- All four saved batch cleanup records verify owned-tab closure, original settings, launcher, owned ports and lock release, with no cleanup error. The controller ended; only the task’s local preview services were stopped. No ADB, phone input or fresh lock query was performed after the operator stop. These records do not describe the phones after the next agent starts using them.
- Raw result paths and SHA-256 digests are in [partial-results.json](partial-results.json). The original interrupted controller manifest is [partial-run-manifest.json](partial-run-manifest.json); handoff proofs are [partial-cleanup.json](partial-cleanup.json). Earlier observations remain in [baseline-summary.md](baseline-summary.md).

Measurements are observations. RAF describes page frame availability; final partial sample intervals and GC effects remain in the raw data. Running audio contexts do not prove audibility. Native fullscreen exercises the physical viewport with the address bar hidden; toolbar collapse-on-scroll and deliberate system edge gestures were not asserted.

**Outcome: Operator-paused with 10/26 completed 15-minute soaks, 9 records reaching the end of later measurements, saved cleanup verified, and remaining phone work incomplete. The owning bead stays open.**
