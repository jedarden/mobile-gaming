# Physical phone test evidence

Game source commit: `f1da015254f0765a3974627a1d93fdd1e495e879`. Local production artifact on codinghome, forwarded to isolated device localhost origins. Raw paths and SHA-256 digests are recorded in results.json.

Measurements are observations, not an automatic pass. Test-mode runs do not satisfy the 15 minute soak.

| Game | Phone | Chrome | Status / soak seconds | First / repeat ready ms | FPS interval min–max | Max °C | Online errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| brain-teaser | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1529 / 1527 | 90.0–90.0 | 32.7 | 1 |
| bridge-race | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 2150 / 1662 | 90.0–90.0 | 32.7 | 0 |
| bus-jam | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1460 / 1460 | 90.0–90.0 | 32.7 | 2 |
| crowd-runner | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1876 / 1665 | 68.2–68.2 | 32.7 | 0 |
| giant-runner | SM-A166U1 | Chrome/158.0.8127.107 | incomplete / 0.0 | — / — | — | 32.8 | 3 |
| jelly-shift | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.3 | 1940 / 1685 | 90.0–90.0 | 32.8 | 6 |
| makeover-run | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1913 / 1632 | 90.0–90.0 | 32.9 | 0 |
| merge-games | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1552 / 1663 | 90.4–90.4 | 33 | 2 |
| parking-escape | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1512 / 1522 | 89.0–89.0 | 33.1 | 0 |
| pull-the-pin | SM-A166U1 | Chrome/158.0.8127.107 | incomplete / 0.0 | — / — | — | 33.1 | 0 |
| satisfying-asmr | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1704 / 1253 | 90.0–90.0 | 33.2 | 4 |
| save-the-character | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1544 / 1576 | 90.0–90.0 | 33.3 | 0 |
| water-sort | SM-A166U1 | Chrome/158.0.8127.107 | incomplete-test-mode / 2.2 | 1546 / 1755 | 54.3–54.3 | 33.6 | 0 |
| brain-teaser | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.3 | 1326 / 1302 | 90.3–90.3 | 30.4 | 1 |
| bridge-race | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1801 / 1425 | 90.3–90.3 | 30.6 | 0 |
| bus-jam | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1161 / 1361 | 79.2–79.2 | 30.6 | 2 |
| crowd-runner | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1648 / 1552 | 90.3–90.3 | 30.7 | 0 |
| giant-runner | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1373 / 1342 | 87.6–87.6 | 31 | 6 |
| jelly-shift | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1642 / 1371 | 65.8–65.8 | 31 | 6 |
| makeover-run | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1506 / 1298 | 88.8–88.8 | 31.1 | 0 |
| merge-games | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.3 | 1323 / 1449 | 76.8–76.8 | 31.3 | 2 |
| parking-escape | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.3 | 1218 / 1430 | 90.3–90.3 | 31.3 | 0 |
| pull-the-pin | Pixel 6 | Chrome/159.0.8154.58 | incomplete / 0.0 | — / — | — | 31.5 | 0 |
| satisfying-asmr | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1360 / 1165 | 90.3–90.3 | 31.5 | 3 |
| save-the-character | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.2 | 1392 / 1294 | 90.3–90.3 | 31.6 | 0 |
| water-sort | Pixel 6 | Chrome/159.0.8154.58 | incomplete-test-mode / 2.3 | 1296 / 1432 | 90.3–90.3 | 31.9 | 0 |

## Coverage gaps and findings

- samsung / brain-teaser: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / bridge-race: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / bus-jam: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / crowd-runner: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / giant-runner: Game readiness timeout (loaded document and canvas); soak: incomplete:not reached; largeText: incomplete:not reached; backgroundResume: incomplete:not reached; addressBar: incomplete:not reached; canvasTargets: incomplete:not reached; systemBackGesture: incomplete:not reached; temperature: incomplete:not reached
- samsung / jelly-shift: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / makeover-run: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / merge-games: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / parking-escape: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / pull-the-pin: Game readiness timeout (loaded document and canvas); soak: incomplete:not reached; largeText: incomplete:not reached; backgroundResume: incomplete:not reached; addressBar: incomplete:not reached; canvasTargets: incomplete:not reached; systemBackGesture: incomplete:not reached; temperature: incomplete:not reached
- samsung / satisfying-asmr: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / save-the-character: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- samsung / water-sort: soak: incomplete:test-mode or short soak; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded
- pixel / brain-teaser: soak: incomplete:test-mode or short soak; backgroundResume: incomplete:background visibility not observed; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / bridge-race: soak: incomplete:test-mode or short soak; backgroundResume: incomplete:background visibility not observed; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / bus-jam: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / crowd-runner: soak: incomplete:test-mode or short soak; backgroundResume: incomplete:background visibility not observed; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / giant-runner: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / jelly-shift: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / makeover-run: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / merge-games: soak: incomplete:test-mode or short soak; backgroundResume: incomplete:background visibility not observed; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / parking-escape: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / pull-the-pin: Game readiness timeout (loaded document and canvas); soak: incomplete:not reached; largeText: incomplete:not reached; backgroundResume: incomplete:not reached; addressBar: incomplete:not reached; canvasTargets: incomplete:not reached; systemBackGesture: incomplete:not reached; temperature: incomplete:not reached
- pixel / satisfying-asmr: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / save-the-character: soak: incomplete:test-mode or short soak; backgroundResume: incomplete:background visibility not observed; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted
- pixel / water-sort: soak: incomplete:test-mode or short soak; addressBar: skipped:physical address-bar shown/hidden not automated; canvasTargets: skipped:canvas internal target bounds not exposed; DOM target measurements recorded; systemBackGesture: skipped:system edge gesture not attempted

Known independently tracked defect: `mobgame-7c7b0361` covers undersized controls; retain the 44 CSS px measurement threshold. Canvas internal bounds and audio audibility are not inferred from DOM bounds or running audio contexts.
