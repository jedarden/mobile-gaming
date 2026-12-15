#!/usr/bin/env python3
"""Run bounded three-game phone leases, retaining per-batch evidence.

This coordinates phone-session.py; it never sends device commands itself.
Existing output is refused. A successful process is not a game pass verdict.
"""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
GAMES = sorted(p.name for p in (ROOT / "src/games").iterdir() if (p / "index.html").is_file())
PROOF_KEYS = ("target_closed", "settings_restored", "launcher", "ports_removed", "locks_released")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", choices=("samsung", "pixel", "both"), default="both")
    parser.add_argument("--commit", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--source-port", type=int, default=18871)
    parser.add_argument("--games", help="comma-separated subset for a focused recheck")
    parser.add_argument("--notify-task")
    parser.add_argument("--pilot", action="store_true", help="two-second test-mode soaks, never acceptance")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if len(args.commit) != 40 or any(c not in "0123456789abcdef" for c in args.commit):
        parser.error("--commit must be the full source commit")
    selected = sorted(set(args.games.split(","))) if args.games else GAMES
    if not selected or any(game not in GAMES for game in selected):
        parser.error("--games must name existing game routes")
    batches = [selected[i:i + 3] for i in range(0, len(selected), 3)]
    if args.dry_run:
        print(json.dumps({"games": selected, "batches": batches, "devices": args.device,
                          "soakSeconds": 2 if args.pilot else 900, "maxLeaseMinutes": 54,
                          "queueHoldMinutes": 55}, indent=2))
        return
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    devices = ["samsung", "pixel"] if args.device == "both" else [args.device]
    summary = {"gameCommit": args.commit, "pilot": args.pilot, "startedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
               "runnerSha256": hashlib.sha256((ROOT / "scripts/phone-runner.mjs").read_bytes()).hexdigest(),
               "state": "working", "devices": {}}
    mutex, processes, stopped = threading.Lock(), [], threading.Event()
    samsung_started = threading.Event()

    def save():
        with mutex:
            temp = output / "night.json.tmp"
            temp.write_text(json.dumps(summary, indent=2) + "\n")
            temp.replace(output / "night.json")

    def notify(text):
        if args.notify_task:
            result = subprocess.run(["shephrd", "followup", args.notify_task, text],
                                    capture_output=True, text=True, timeout=90)
            (output / "notification.log").open("a").write(result.stdout + result.stderr)

    def stop(_sig, _frame):
        stopped.set()
        for process in processes:
            if process.poll() is None:
                process.send_signal(signal.SIGINT)

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)

    def worker(device):
        records = summary["devices"][device] = []
        if device == "pixel" and "samsung" in devices:
            # Samsung begins first; do not make Pixel wait through its whole run.
            samsung_started.wait(timeout=45)
        try:
            for index, games in enumerate(batches, 1):
                if stopped.is_set():
                    break
                directory = output / device / f"batch-{index:02}"
                results = directory / "results"
                directory.parent.mkdir(parents=True, exist_ok=True)
                cdp_port, web_port = (19371, 18771) if device == "samsung" else (19372, 18772)
                expiry = dt.datetime.now(dt.timezone.utc) + dt.timedelta(minutes=50)
                command = [sys.executable, str(ROOT / "scripts/phone-session.py"), "--device", device,
                           "--cdp-port", str(cdp_port), "--web-port", str(web_port),
                           "--source-port", str(args.source_port), "--output", str(directory),
                           "--queue-reason", f"mobile-gaming account-free game lane: {device} batch {index:02} "
                                             f"games={','.join(games)} commit={args.commit[:12]}",
                           "--",
                           "node", str(ROOT / "scripts/phone-runner.mjs"), "--commit", args.commit,
                           "--evidence-dir", str(results), "--device-json", str(directory / "device.json"),
                           "--lease-expires", expiry.isoformat(), "--hard-end-et", "08:25", "--games", ",".join(games),
                           "--control-command", sys.executable,
                           "--control-args", json.dumps([str(ROOT / "scripts/phone-session.py"), "control"])]
                if args.pilot:
                    command.extend(["--test-mode", "--soak-seconds", "2"])
                log = directory.parent / f"batch-{index:02}.log"
                record = {"games": games, "directory": str(directory), "log": str(log), "state": "working"}
                records.append(record)
                save()
                with log.open("w") as stream:
                    process = subprocess.Popen(command, cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT)
                    processes.append(process)
                    if device == "samsung":
                        for _ in range(80):
                            if (directory / "device.json").exists() or process.poll() is not None:
                                break
                            time.sleep(.25)
                        samsung_started.set()
                    code = process.wait()
                record["exitCode"] = code
                cleanup_file = directory / "cleanup.json"
                cleanup = json.loads(cleanup_file.read_text()) if cleanup_file.exists() else {}
                queue_file = directory / "queue.json"
                if queue_file.exists():
                    hold = json.loads(queue_file.read_text())
                    record["queueHold"] = {"id": hold.get("holdId"), "grantedAt": hold.get("grantedAt"),
                                           "released": hold.get("released")}
                record["cleanupVerified"] = bool(cleanup and not cleanup.get("errors") and all(cleanup.get(k) for k in PROOF_KEYS))
                if not record["cleanupVerified"]:
                    record["state"] = "blocked:cleanup unverified or lease refused; no retry"
                    save()
                    notify(f"Phone test safety event for {device}: lease batch{index} did not verify cleanup (or refused before input). No further leases on this device. Evidence {directory}; inspect exact cleanup/log and owning bead mobgame-8a2a8b1a. Other device can finish independently.")
                    break
                run_file = results / "run.json"
                run = json.loads(run_file.read_text()) if run_file.exists() else {}
                record["runnerStatus"] = run.get("status")
                record["selected"] = [{"game": r["game"], "status": r.get("status"), "reason": r.get("reason"),
                                       "soakSecondsObserved": r.get("soakSecondsObserved")} for r in run.get("results", []) if r["game"] in games]
                record["state"] = "recorded"
                save()
                # Never auto-retry a thermal, transport, deadline or control stop.
                if run.get("stopReason") or (code != 0 and not args.pilot):
                    record["state"] = "stopped:" + str(run.get("stopReason") or "runner failure")
                    save()
                    break
        except Exception as error:
            records.append({"state": "controller-error", "reason": str(error)})
            save()
        finally:
            if device == "samsung":
                samsung_started.set()

    threads = [threading.Thread(target=worker, args=(device,)) for device in devices]
    save()
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    summary["state"] = "interrupted" if stopped.is_set() else "ready-for-review"
    summary["endedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
    save()
    notify(f"Exact overnight phone-run completion event: {output}/night.json is {summary['state']}. Resume owning task mobgame-8a2a8b1a: inspect per-game real evidence and cleanup, finish any authorized checks/fixes while before08:30 ET, aggregate all13x2 results, run required gate, commit explicit paths/push origin main, record Outcome and close only if every acceptance passes. This event is measurement completion, not a pass claim.")


if __name__ == "__main__":
    main()
