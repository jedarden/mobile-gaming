# Real phone measurement runner

Run `scripts/phone-runner.mjs` against a **production build of the recorded game
commit**, served at the parent's isolated local origin. Node 22+ is required
(Node 24 tested). No extra dependency or browser install is needed by the runner.
The parent owns the phone lease and delivery under `mobgame-8a2a8b1a`.

The preferred attachment is a page websocket supplied by the lease wrapper:

```bash
node scripts/phone-runner.mjs \
  --page-ws "$MG_PHONE_PAGE_WS" --target-id "$MG_PHONE_TARGET_ID" \
  --url "$MG_PHONE_BASE_URL" --device "$MG_PHONE_DEVICE" \
  --commit f1da015254f0765a3974627a1d93fdd1e495e879 \
  --evidence-dir /home/coding/scratch/phone-evidence/v1-samsung-001 \
  --lease-expires 2026-12-13T04:00:00Z \
  --games water-sort,bus-jam,brain-teaser \
  --control-command python3 \
  --control-args '["/home/coding/mobile-gaming/scripts/phone-session.py","control"]'
```

The four `MG_PHONE_*` values above are also defaults when the matching options
are omitted. Replace the example lease timestamp with the current wrapper's
actual expiry. `--lease-expires` is required and must be 30 seconds to 60 minutes
in the future. The runner stops 15 seconds before the earlier of that expiry and
`--hard-end-et HH:MM` (default `08:30`, America/New_York, DST aware). The wrapper
must independently enforce the overnight window and its shorter lease deadline.

`--cdp http://127.0.0.1:PORT` instead creates a target using
`PUT /json/new?about:blank`. Android Chrome may reject that endpoint. In that case
the parent creates a target with raw browser CDP `Target.createTarget`, registers
its ID for fail-safe cleanup, and supplies its page websocket. The runner never
requests a tab list, discovers targets, connects Playwright to a browser endpoint,
or reads any existing page. It sends `Page.close` only on its own page socket and
then disconnects. It never sends `Browser.close`. A failed close is recorded as
unconfirmed and must be finished by the parent.

## Wrapper contract

`scripts/phone-session.py` implements the physical lease on codinghome and a
bounded remote guard on bench. **Every lease is routed through the shared
research-scheduling phone queue before anything touches adb, locks or SSH** (see
below). It preserves existing lock inodes and takes Samsung's bench locks or
Pixel's codinghome locks in the recorded order. Pixel
requires `adb-check` to print `connected`; every actual ADB call has an explicit
serial. The remote guard restores settings and its target/ports after SSH EOF,
signals or its 55 minute deadline. The local deadline is 54 minutes. Entry and
each control action enforce the overnight window, stopping by 08:25 ET to allow
cleanup before 08:30. Research ledgers must exist and have no unclosed reservation.
Pixel's battery monitor timer is restored to its original active/inactive state.

### Phone queue routing

The lease reserves the device through the installed `phoneq` client
(`~/.local/lib/research-scheduling/phoneq.py`; Pixel is settled on codinghome,
Samsung over SSH on bench) against the shared research-scheduling Budget — the
same queue the research lanes and the operator use. The reviewed lane presented
to the queue is the **account-free game lane**: games run in an owned,
signed-out Chrome tab; no accounts are touched. `--queue-reason` names the lane
and batch (`phone-night.py` supplies games and commit per batch).

The lifecycle is: `request` a hold (default `--queue-minutes 55`, capped at 60,
covering the 54-minute lease alarm) → poll `status` until that hold is granted
(`--queue-wait-seconds`, default 480) → acquire the physical locks → run the
lease → release the hold in the finally block, after the locks are already free
so a queued consumer can be granted immediately. The hold is requested before
the locks are taken, so the queue's own both-locks-free handover check never
deadlocks against this lease. While the hold is live, research lanes refuse to
reserve the device; the phone appears taken in `phoneq status` for the whole
lease. There is no direct-lock fallback: if the queue is unreachable, the lease
refuses.

Interlocks:

- A request reply with `closure_verified: false` refuses the lease: automated
  work stays blocked until a reviewed recovery clears the ledger.
- A granted hold may have preempted a research lane; that lane stays unclosed
  (`outcome: preempted`, `closure: false`) by design. This lease's own ledger
  guard then refuses to drive the phone — preemption never shortcuts closure.
  The producer workspace owns recovery review.
- Release policy: refused before device contact, or cleanup fully verified →
  release. Reached the device but cleanup did not verify → the hold is
  deliberately **left to expire** (recorded in `queue.json`), so no later
  consumer can be granted a phone this lease never proved clean.
- `--queue-command` overrides the client argv (JSON array); tests inject a fake
  client and never touch the live Budget.

Each lease writes `queue.json` in its output directory: hold ID, reason,
minutes, grant timestamp, release outcome and every request/status/release
event with return codes. `phone-night.py` copies the hold ID and release
outcome into its `night.json` batch records.

Start a local production preview on codinghome at port 18871, from an archive of
the supplied commit, then use a **new** evidence root. Three-game batches fit
within a lease, with a 900 second soak per selected game:

```bash
python3 scripts/phone-night.py --device both --commit FULL_40_CHARACTER_SHA \
  --output /home/coding/scratch/phone-evidence/NEW_NIGHT --dry-run
python3 scripts/phone-night.py --device both --commit FULL_40_CHARACTER_SHA \
  --source-port 18871 --output /home/coding/scratch/phone-evidence/NEW_NIGHT
```

The coordinator starts Samsung first and then Pixel, and releases/reacquires
locks between batches. It does not retry thermal, transport, control or cleanup
failures. A thermal stop persists a task-specific hold under bench's
`~/scratch/mobile-gaming-phone-DEVICE-thermal.json`; a future lease refuses until
the current reading is below 36 C. It never replaces a phone lock or changes a
research ledger. Control actions and independently reread font/rotation settings
are recorded in `control-events.jsonl`.

The source preview is forwarded via SSH remote loopback ports 18771/18772 and
per-device ADB reverse rules. CDP uses owned forward ports 19371/19372, with SSH
local loopback forwards. `--no-rebind` refuses existing ADB rules. Cleanup removes
only rules created by this lease. Each batch saves `device.json`, `chrome.json`,
`cleanup.json`, a runner result directory and a log; `night.json` is the overall
controller checkpoint. Check all cleanup booleans and errors before any further
phone use. Do not equate controller completion or exit zero with game acceptance.

For durable unattended execution, run this bounded command as a task-specific
transient user service, with a finite runtime and `KillSignal=SIGINT`. An optional
`--notify-task SHEPHRD_TASK_ID` sends one exact completion event through shephrd
for review; it does not close the bead or grant further authority. Stop the
task-specific preview service after the last review. A short `--pilot` run uses
two-second soaks and is always incomplete for acceptance.
Use `--games merge-games` (or another comma-separated subset) on the coordinator
for a focused later recheck; select a fresh evidence root and the exact fixed
game commit and production preview. It never reuses or overwrites an earlier run.

The parent acquires the specified nonblocking phone locks, checks reservations,
creates/registers the owned target, handles SSH/ADB ports and serials, provides
production serving, and saves all settings before changing them. On every exit,
including signals and runner failure, it restores the original settings, closes
only the registered target, restores the launcher, removes its own forwards and
releases locks. The runner performs no phone or ADB commands itself.

`--control-command EXECUTABLE --control-args '["fixed","arguments"]'` invokes
`EXECUTABLE fixed arguments ACTION` with **no shell**. Environment is inherited,
including `MG_PHONE_CONTROL_SOCKET`. Actions are `temperature`, `portrait`,
`landscape`, `large-text`, `normal-text`, `background`, `foreground`, `offline`,
and `online`. The last two remove/restore only this lease's ADB reverse rule;
their JSON includes `originDisconnected: true/false` respectively.
Non-temperature actions must exit zero and print JSON `{"ok":true}`. Temperature
must print a Celsius number or `{"ok":true,"temperatureC":32.4}`. Commands have an
8 second timeout, bounded by the remaining lease, and bounded output. Failures
remain incomplete. The parent wrapper performs final settings restoration; the
runner's `normal-text` is a requested test baseline, not a saved-state restore.
Portrait is requested before each game, after landscape, and before large text.

Alternatively `--temperature-command '["/path/program","arg"]'` supplies an
independent temperature command. `--orientation-command`, `--font-command`, and
`--background-command` accept JSON argv arrays, with their action appended.
The shared control command handles actions without a separate override. A missing
hook is recorded as skipped; portrait/landscape fall back to **labeled CDP
emulation**, not physical rotation. The runner does not implement a socket client
from `MG_PHONE_CONTROL_SOCKET` alone: supply the control executable.

Temperature is sampled before connection, before each game and every minute of
soak. A failed temperature command or a reading **>=42 C aborts the run**. The
parent must let the phone cool below 36 C before a later lease. Without a
command, thermal measurement is explicitly skipped; use a command for real runs.

`--device-json /path/metadata.json` records wrapper-supplied device model, Android
version, settings, and other metadata. Renderer user agent, platform, memory hint
and logical CPU count are read only from the owned target. A supplied commit is
provenance asserted by the parent: the runner does not verify the served build's
bytes match that commit.

## Measurements and interpretation

Catalog discovery combines `scripts/portal-games.js` with `src/games/*/index.html`,
deduplicated across portals. The portal catalog currently enables only Water Sort;
directory discovery supplies the other twelve games.
All 13 games receive a JSON record. `--games a,b,c` runs a bounded subset and
marks other games skipped for this lease; aggregate selected records from later
versioned evidence directories in the parent. Evidence directories must be new;
existing output is never overwritten. There is one `<game>.json` per game,
`run.json` for metadata, deadline and cleanup, and PNG viewport screenshots.
Records are updated during the run, including minute samples.

The default soak is 900 seconds **per selected game**, with actual touch input
every ten seconds and local restart controls to keep short games exercising
input. Coordinate taps/drags follow the existing E2E canvas patterns, using CDP
`Input.dispatchTouchEvent`, not DOM events, mouse clicks or state mutation.
Water Sort uses its read-only state and tube layout to pour from a nonempty tube
into an empty one; Pull the Pin uses a current pin coordinate; Save the Character
taps its first rendered choice on the live canvas. Other games use E2E smoke
gestures. Each input records trusted touch delivery, UI/state deltas, scroll/zoom changes,
and frame measurements across that gesture. This is scripted smoke play, not a
solver: delivery does not prove a valid move, completion or a correct result.
Touch coordinates inside a canvas are not enough to prove internal hit-target
sizes; only visible DOM controls have measured CSS bounds and a 44px flag.

Measurements include first/repeat navigation timing and navigation entries,
runtime/console/log warnings and errors with phase tags, RAF FPS and intervals
over 50ms, long tasks where supported, CDP heap samples and drift, portrait and
landscape viewport/layout overflow and screenshots, Agentation mounted state,
large-text screenshots when a hook exists, and audio context states after first
touch and actual background/foreground hooks. Phase `offline` errors belong to
the intentional network-blocking check, not online production error counts.
Compare `drift.intervals` and `inputs[].playFrameSample` for soak and scripted-play
FPS. RAF measures page frame availability, not engine render throughput; a page
RAF continuing while a game has ended is not proof of game FPS. Heap drift is
not a leak diagnosis. First visit preserves existing browser cache/storage and
is not a cold-cache claim. Navigation readiness requires a new document and a
loaded canvas, not just the prior document remaining visible.

Audio arrays can be empty, suspended or running. The runner creates no synthetic
audio context and never calls the game's internal resume method. Background
evidence includes a bounded 64-event `visibilitychange` history with sequence
numbers and timestamps. The before-background sequence limits evidence to that
background attempt, including hidden transitions only visible in the history
after foregrounding. Missing hidden or foreground visibility stays incomplete;
a suspended audio context alone does not establish a background transition. Running
contexts do not prove audible output; parent listening remains necessary.
The runner captures normal browser chrome and then requests native fullscreen
from an instrumented trusted touch to hide the address bar. This exercises the
physical viewport; it is not a game-provided fullscreen control or a claim that
Chrome collapses its toolbar on scroll. Fullscreen is exited in a finally block.
An unsuccessful request remains incomplete. URL stability is checked across
scripted touches; deliberate system edge/back gestures are not attempted.
A wrapper action success records the action and screenshot; the screenshot
and screen/text metrics remain the evidence, not an automatic layout pass.

HTTP routing permits only the supplied local origin (external SDK/analytics and
other resources fail). Online service workers are bypassed so their network
requests do not bypass target routing. WebSocket, WebTransport and peer connections
from the page are disabled, and `window.open` is disabled. Local
`mg:global:analytics` writes are suppressed without deleting existing data.
Use a dedicated local production origin, never an authenticated or public analytics
origin. This is target-scoped interception, not a phone-wide firewall; the parent
must keep its local served artifact trusted (arbitrary worker traffic is not a
security isolation boundary).

With the physical control hook, the offline phase enables the inspected
same-origin service worker, warms two controlled visits, disables the browser's
HTTP cache, and removes only the owned ADB origin reverse rule. It then reloads
and sends game input while the origin server is unreachable from that phone.
The origin rule, cache setting and worker bypass are restored in a finally
block. This tests Cache Storage rather than a still-reachable localhost server;
Wi-Fi and cellular settings are untouched. The reviewed worker fetches only its
own origin, whose code and origin are isolated from real accounts and analytics.
Without a physical hook, target-request blocking is a limited fallback and
service-worker validation remains explicitly skipped. A worker failing to take
control or a failed cached reload remains incomplete/failed, not unsupported.

`status: measured` means measurements reached the end; it is **not a pass**.
Inspect explicit skipped checks, errors, thermal readings, images and observed
states. Unselected games remain skipped. An interrupted or deadline-limited game
is incomplete, and remaining games have explicit reasons. The parent assesses
acceptance, creates defect records, runs required full gates, and commits.

## Small verification

```bash
node --check scripts/phone-runner.mjs
node scripts/phone-runner.mjs --self-test
PYTHONDONTWRITEBYTECODE=1 python3 tests/phone-session.test.py
```

Embedded tests run without phones, browser discovery or ADB. They cover safety
arguments, temperature parsing, routing origin matching, ET DST deadlines,
owned target identity, actual Water Sort state/layout coordinates, a 42 C abort
with all thirteen skipped results, analytics write suppression, and CDP
pending-operation cleanup, bounded visibility history, and detecting hidden
transitions between samples without reusing an earlier background event. Add
`--test-mode --soak-seconds 2` to the real CLI for a short plumbing check. Test
mode always records `incomplete-test-mode` and cannot satisfy the 15 minute soak.
Exit 0 means the runner reached `measured`; exit 2 means incomplete/test mode;
exit 1 means invalid arguments/setup. None replaces the repository's full
`scripts/definition-of-done.sh`, which the parent owns for this implementation.
