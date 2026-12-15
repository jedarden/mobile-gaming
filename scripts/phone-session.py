#!/usr/bin/env python3
"""Bounded physical-phone lease and Android hooks for phone-runner.mjs.

Run on codinghome. The lease reserves the device through the shared
research-scheduling phone queue before touching adb, locks or SSH, and
releases the hold on every exit path. The remote guard owns restoration
even if SSH disappears. Only its explicitly created Chrome target may be
inspected or closed.
"""
import argparse
import contextlib
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.request
from zoneinfo import ZoneInfo

SETTINGS = [("system", "font_scale"), ("system", "accelerometer_rotation"),
            ("system", "user_rotation"), ("system", "screen_off_timeout"),
            ("global", "stay_on_while_plugged_in")]
PROOF_KEYS = ("target_closed", "settings_restored", "launcher", "ports_removed", "locks_released")
QUEUE_POLL_SECONDS = 5


def default_queue_reason(device):
    return ("mobile-gaming account-free game lane on " + device + ": physical game tests "
            "in an owned Chrome tab; no accounts, no sign-in; settings recorded and restored")


def window_open():
    now = dt.datetime.now(ZoneInfo("America/New_York"))
    minute = now.hour * 60 + now.minute
    return minute >= 21 * 60 + 15 or minute < 8 * 60 + 25


def checked_ledger(path):
    data = json.loads(path.read_text())
    rows = data["sessions"]
    if not isinstance(rows, dict):
        raise RuntimeError("unknown ledger schema")
    if any(not row.get("closure") or not row.get("ended_at") for row in rows.values()):
        raise RuntimeError("research ledger has an unclosed reservation")
    return {"path": str(path), "sessions": len(rows), "unclosed": 0,
            "latest_end": max((r["ended_at"] for r in rows.values()), default=None)}


def take_lock(path):
    # Open the existing inode, never truncate or replace shared lock files.
    fd = os.open(path, os.O_RDWR | os.O_CLOEXEC)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BaseException:
        os.close(fd)
        raise
    return fd


def cleanup_verified(cleanup):
    return bool(cleanup) and not cleanup.get("errors") and all(cleanup.get(k) for k in PROOF_KEYS)


def settle_queue_release(queue, ready, cleanup):
    """End the queue hold according to what the lease proved.

    Refused before device contact or fully verified cleanup: release, the
    phone is free and clean. Reached the device but cleanup did not verify:
    leave the hold to its own minutes deadline so no later consumer can be
    granted a phone this lease never proved clean. Returns whether cleanup
    was verified.
    """
    verified = cleanup_verified(cleanup)
    if queue.hold_id:
        if not ready:
            queue.release("lease refused before device contact")
        elif verified:
            queue.release("lease complete; cleanup verified")
        else:
            queue.leave_to_expire("cleanup unverified; no later consumer may treat this phone as clean")
    return verified


class PhoneQueue:
    """Reserve the device through the shared research-scheduling phone queue.

    The installed phoneq client owns hold identity and grant ordering against
    the authoritative Budget: pixel is settled on codinghome, samsung over SSH
    on bench. The lease asks for a hold first and only drives the phone while
    that hold is granted; other queue consumers and research lanes see the
    device as taken for the whole lease. No direct-lock fallback exists: if the
    queue cannot be reached, the lease refuses.
    """

    def __init__(self, command, device, reason, minutes, wait_seconds):
        self.command = list(command)
        self.device = device
        self.reason = reason
        self.minutes = minutes
        self.wait_seconds = wait_seconds
        self.hold_id = None
        self.granted_at = None
        self.released = None
        self.events = []

    def _record(self, event):
        event["at"] = dt.datetime.now(dt.timezone.utc).isoformat()
        self.events.append(event)
        return event

    def _run(self, *cli, timeout):
        event = self._record({"cli": list(cli)})
        try:
            result = subprocess.run([*self.command, *cli], capture_output=True, text=True,
                                    timeout=timeout)
        except (OSError, subprocess.SubprocessError) as error:
            event["error"] = str(error)[:300]
            raise RuntimeError("phone queue " + cli[0] + " unavailable: " + str(error)[:200]) from error
        event["returncode"] = result.returncode
        try:
            event["reply"] = json.loads(result.stdout) if result.stdout.strip() else {}
        except ValueError:
            event["reply_text"] = result.stdout[:400]
        if result.stderr.strip():
            event["stderr"] = result.stderr.strip()[:400]
        if result.returncode:
            detail = event.get("stderr") or json.dumps(event.get("reply") or event.get("reply_text") or "")
            raise RuntimeError("phone queue " + cli[0] + " failed: " + detail[:250])
        return event["reply"]

    def acquire(self):
        """Request a hold and return only once it is granted (state held)."""
        if not (1 <= self.minutes <= 60):
            raise RuntimeError("queue hold must be between 1 and 60 minutes")
        if not isinstance(self.reason, str) or not self.reason.strip():
            raise RuntimeError("queue hold reason required")
        reply = self._run("request", "--phone", self.device, "--reason", self.reason.strip()[:400],
                          "--minutes", str(self.minutes), timeout=90)
        self.hold_id = reply.get("id")
        if not self.hold_id:
            raise RuntimeError("phone queue request returned no hold ID")
        if reply.get("state") == "unavailable":
            # The request may still have been committed; hold_id is kept so the
            # finally block can inspect or release that exact hold.
            raise RuntimeError("phone queue request outcome unknown: "
                               + str(reply.get("warning", ""))[:200])
        if reply.get("closure_verified") is False:
            raise RuntimeError("phone queue reports unverified app closure; "
                               "automated work stays blocked")
        if reply.get("state") != "held":
            deadline = time.monotonic() + self.wait_seconds
            while True:
                if time.monotonic() >= deadline:
                    raise RuntimeError("phone queue hold not granted within "
                                       + str(self.wait_seconds) + "s; releasing it")
                time.sleep(QUEUE_POLL_SECONDS)
                status = self._run("status", "--json", timeout=45)
                entry = next((phone for phone in status.get("phones", [])
                              if phone.get("phone") == self.device), None)
                if entry is None or entry.get("state") == "unavailable":
                    continue
                current = entry.get("current") or {}
                if entry.get("state") == "held" and current.get("id") == self.hold_id:
                    break
                if entry.get("state") in ("idle", "running"):
                    raise RuntimeError("phone queue hold " + self.hold_id
                                       + " is no longer pending (state " + entry["state"] + ")")
        self.granted_at = self._record({"granted": True})["at"]
        return self.hold_id

    def release(self, why):
        """Release the hold; failures are recorded, never raised from cleanup."""
        if not self.hold_id or self.released:
            return None
        self.released = why
        try:
            reply = self._run("release", self.hold_id, timeout=60)
            self._record({"released": why, "state": reply.get("state")})
            return reply
        except Exception as error:
            # The hold also expires on its own minutes deadline.
            self._record({"release_failed": why, "error": str(error)[:300]})
            return None

    def leave_to_expire(self, why):
        """Keep a granted hold after unverified cleanup so the phone stays
        reserved until a human reviews; releasing would present it as clean."""
        if self.released:
            return
        self.released = "left-to-expire: " + why
        self._record({"left_to_expire": True, "why": why})

    def save(self, path):
        path.write_text(json.dumps({
            "schema": "phone-lease-queue/v1", "device": self.device, "reason": self.reason,
            "minutes": self.minutes, "holdId": self.hold_id, "grantedAt": self.granted_at,
            "released": self.released, "events": self.events}, indent=2) + "\n")


def remote_guard(args):
    """Runs on bench over a private stdio RPC channel, not a TCP service."""
    locks, original, changed, owned = [], {}, False, None
    forward = reverse = False
    thermal_hold = Path.home() / "scratch" / ("mobile-gaming-phone-" + args.device + "-thermal.json")
    adb_base = ["adb"] + (["-P", "5038"] if args.device == "pixel" else [])
    adb_base += ["-s", "21051FDF600DQ9" if args.device == "pixel" else "R5CY23XTCSX"]

    def adb(*parts, check=True):
        p = subprocess.run(adb_base + list(parts), capture_output=True, text=True, timeout=15)
        if check and p.returncode:
            raise RuntimeError("adb operation failed: " + p.stderr.strip()[:300])
        return p.stdout.strip()

    def temperature():
        text = adb("shell", "dumpsys", "battery")
        match = re.search(r"^\s*temperature:\s*(\d+)\s*$", text, re.M)
        if not match:
            raise RuntimeError("current battery temperature unavailable")
        value = int(match[1]) / 10
        if value >= 42:
            thermal_hold.parent.mkdir(parents=True, exist_ok=True)
            thermal_hold.write_text(json.dumps({"temperatureC": value, "at": dt.datetime.now(dt.timezone.utc).isoformat()}))
        return value

    def setting(namespace, key, value):
        adb("shell", "settings", "delete" if value == "null" else "put", namespace, key,
            *([] if value == "null" else [value]))

    def interrupted(_sig, _frame):
        raise TimeoutError("phone lease interrupted or expired")

    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT, signal.SIGALRM):
        signal.signal(sig, interrupted)
    signal.alarm(55 * 60)
    try:
        if not window_open():
            raise RuntimeError("outside phone test window")
        if args.device == "samsung":
            for path in ("/run/user/1000/phone-input.lock", "/tmp/adb-R5CY23XTCSX.lock"):
                locks.append(take_lock(path))
            ledger = checked_ledger(Path.home() / ".local/state/research-scheduling/samsung.json")
        else:
            ledger = {"checked_on": "codinghome under local locks"}
        if adb("get-state") != "device":
            raise RuntimeError("phone not connected")
        initial_temp = temperature()
        if initial_temp >= 42:
            raise RuntimeError("battery at thermal stop threshold")
        if thermal_hold.exists():
            if initial_temp >= 36:
                raise RuntimeError("thermal cooldown hold: must cool below 36 C before resuming")
            thermal_hold.unlink()
        for namespace, key in SETTINGS:
            original[namespace + ":" + key] = adb("shell", "settings", "get", namespace, key)
        # Refuse a secure lock screen. Never change authentication or bypass it.
        trust = adb("shell", "dumpsys", "trust")
        if re.search(r"deviceLocked=true", trust):
            raise RuntimeError("phone locked; operator handling required")
        meta = {"device": args.device, "serial": adb_base[-1], "ledger": ledger,
                "model": adb("shell", "getprop", "ro.product.model"),
                "android": adb("shell", "getprop", "ro.build.version.release"),
                "settings": original, "temperatureC": initial_temp,
                "size": adb("shell", "wm", "size"), "density": adb("shell", "wm", "density"),
                "started_at": dt.datetime.now(dt.timezone.utc).isoformat()}
        print(json.dumps({"ready": meta}), flush=True)
        for line in sys.stdin:
            try:
                request = json.loads(line)
                action = request["action"]
                if action == "finish":
                    break
                if not window_open():
                    raise TimeoutError("phone test cleanup deadline reached")
                temp = temperature()
                if temp >= 42:
                    raise TimeoutError("battery temperature reached 42 C")
                result = {"ok": True, "temperatureC": temp}
                if action == "prepare":
                    changed = True
                    setting("system", "screen_off_timeout", "1800000")
                    setting("system", "accelerometer_rotation", "0")
                    setting("system", "user_rotation", "0")
                    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
                    adb("shell", "am", "start", "-n", "com.android.chrome/com.google.android.apps.chrome.Main")
                    adb("forward", "--no-rebind", "tcp:" + str(args.cdp_port), "localabstract:chrome_devtools_remote")
                    forward = True
                    adb("reverse", "--no-rebind", "tcp:" + str(args.web_port), "tcp:" + str(args.web_port))
                    reverse = True
                elif action == "target":
                    if owned:
                        raise RuntimeError("target already registered")
                    owned = request["target"]
                    if not re.fullmatch(r"[A-Za-z0-9_-]+", owned):
                        owned = None
                        raise RuntimeError("invalid target ID")
                elif action in ("portrait", "landscape"):
                    setting("system", "accelerometer_rotation", "0")
                    setting("system", "user_rotation", "1" if action == "landscape" else "0")
                    time.sleep(1)
                elif action in ("large-text", "normal-text"):
                    setting("system", "font_scale", "1.3" if action == "large-text" else original["system:font_scale"])
                    time.sleep(1)
                elif action == "background":
                    adb("shell", "input", "keyevent", "KEYCODE_HOME")
                    time.sleep(1)
                elif action == "foreground":
                    adb("shell", "am", "start", "-n", "com.android.chrome/com.google.android.apps.chrome.Main")
                    time.sleep(1)
                elif action == "temperature":
                    pass
                elif action == "offline":
                    if not reverse:
                        raise RuntimeError("origin tunnel is not owned by this lease")
                    adb("reverse", "--remove", "tcp:" + str(args.web_port))
                    reverse = False
                    result["originDisconnected"] = True
                elif action == "online":
                    if reverse:
                        raise RuntimeError("origin tunnel is already present")
                    adb("reverse", "--no-rebind", "tcp:" + str(args.web_port), "tcp:" + str(args.web_port))
                    reverse = True
                    result["originDisconnected"] = False
                elif action == "screenshot":
                    raise RuntimeError("use CDP screenshot of the owned page")
                else:
                    raise ValueError("unsupported phone control action")
                if action in ("portrait", "landscape", "large-text", "normal-text"):
                    result["fontScale"] = adb("shell", "settings", "get", "system", "font_scale")
                    result["userRotation"] = adb("shell", "settings", "get", "system", "user_rotation")
                print(json.dumps(result), flush=True)
            except (TimeoutError, KeyboardInterrupt):
                raise
            except Exception as error:
                print(json.dumps({"error": str(error)}), flush=True)
    except BaseException as error:
        print(json.dumps({"error": str(error)}), flush=True)
    finally:
        signal.alarm(0)
        # Ignore repeated signals during bounded cleanup; each adb call times out.
        for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
            signal.signal(sig, signal.SIG_IGN)
        cleanup = {"target_closed": owned is None, "settings_restored": not changed,
                   "launcher": not changed, "ports_removed": True, "errors": []}
        if owned:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{args.cdp_port}/json/close/{owned}", timeout=5) as response:
                    cleanup["target_closed"] = response.status == 200
            except Exception as error:
                # Runner normally closes its own target first. A 404 is expected.
                if getattr(error, "code", None) == 404:
                    cleanup["target_closed"] = True
                else:
                    cleanup["errors"].append("close target: " + str(error))
        if changed:
            for namespace, key in SETTINGS:
                try:
                    setting(namespace, key, original[namespace + ":" + key])
                except Exception as error:
                    cleanup["errors"].append("restore " + key + ": " + str(error))
            try:
                cleanup["settings_restored"] = all(
                    adb("shell", "settings", "get", ns, key) == original[ns + ":" + key]
                    for ns, key in SETTINGS)
            except Exception as error:
                cleanup["errors"].append("settings: " + str(error))
            try:
                adb("shell", "input", "keyevent", "KEYCODE_HOME")
                time.sleep(.5)
                focus = adb("shell", "dumpsys", "activity", "activities")
                cleanup["launcher"] = bool(re.search(
                    r"topResumedActivity=.*(?:com\.sec\.android\.app\.launcher|com\.google\.android\.apps\.nexuslauncher)", focus))
            except Exception as error:
                cleanup["errors"].append("launcher: " + str(error))
        for created, verb, port in ((forward, "forward", args.cdp_port), (reverse, "reverse", args.web_port)):
            if created:
                try:
                    adb(verb, "--remove", "tcp:" + str(port))
                except Exception as error:
                    cleanup["ports_removed"] = False
                    cleanup["errors"].append(str(error))
        for fd in reversed(locks):
            os.close(fd)
        cleanup["locks_released"] = True
        cleanup["ended_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
        print(json.dumps({"cleanup": cleanup}), flush=True)


def control_client(action):
    path = os.environ["MG_PHONE_CONTROL_SOCKET"]
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(45)
        sock.connect(path)
        sock.sendall((json.dumps({"action": action}) + "\n").encode())
        response = sock.makefile("r").readline()
        print(response.strip())
        if "error" in json.loads(response):
            raise SystemExit(1)


def local_session(args):
    if not window_open():
        raise RuntimeError("outside phone test window")
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    locks, remote, tunnel, server, child = [], None, None, None, None
    rpc_lock = threading.Lock()
    event_lock = threading.Lock()
    ready = None
    timer_was_active = False
    cleanup = None
    try:
        queue_command = [str(part) for part in json.loads(args.queue_command)]
    except (ValueError, TypeError) as error:
        raise RuntimeError("invalid --queue-command JSON argv: " + str(error)) from error
    if not queue_command or not all(queue_command):
        raise RuntimeError("--queue-command must be a non-empty JSON argv array")
    queue = PhoneQueue(queue_command, args.device,
                       args.queue_reason.strip() or default_queue_reason(args.device),
                       args.queue_minutes, args.queue_wait_seconds)

    def stop(_sig, _frame):
        raise TimeoutError("local phone lease interrupted or expired")

    def rpc(action, **kwargs):
        with rpc_lock:
            remote.stdin.write(json.dumps({"action": action, **kwargs}) + "\n")
            remote.stdin.flush()
            line = remote.stdout.readline()
            if not line:
                raise RuntimeError("remote guard lost; stop all phone input")
            response = json.loads(line)
            if "error" in response:
                raise RuntimeError(response["error"])
            return response

    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            try:
                request = json.loads(self.rfile.readline(4096))
                result = rpc(request["action"])
            except Exception as error:
                result = {"error": str(error)}
            with event_lock, (output / "control-events.jsonl").open("a") as events:
                events.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(),
                                         "action": request.get("action"), "result": result}) + "\n")
            self.wfile.write((json.dumps(result) + "\n").encode())

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGALRM):
        signal.signal(sig, stop)
    signal.alarm(54 * 60)
    try:
        # The hold is granted against free locks before this process takes any,
        # so the queue's own handover check never deadlocks against us. While
        # the hold is live, research lanes refuse to reserve the device.
        queue.acquire()
        queue.save(output / "queue.json")
        if args.device == "pixel":
            check = subprocess.run(["adb-check"], capture_output=True, text=True, timeout=15)
            if check.returncode or check.stdout.strip() != "connected":
                raise RuntimeError("adb-check did not print connected")
            for path in (Path.home() / ".local/state/x-feed-curator/dispatch.lock", Path("/run/user/1000/phone-input.lock")):
                locks.append(take_lock(path))
            ledger = checked_ledger(Path.home() / ".local/state/research-scheduling/pixel.json")
            (output / "ledger.json").write_text(json.dumps(ledger, indent=2) + "\n")
            timer_was_active = subprocess.run(["systemctl", "--user", "is-active", "--quiet", "pixel6-battery-monitor.timer"]).returncode == 0
            subprocess.run(["systemctl", "--user", "stop", "pixel6-battery-monitor.timer", "pixel6-battery-monitor.service"], check=True, timeout=30)
        code = Path(__file__).read_text()
        command = "python3 -u -c " + shlex.quote(code) + " --remote --device " + args.device + f" --cdp-port {args.cdp_port} --web-port {args.web_port}"
        remote = subprocess.Popen(["ssh", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "bench", command],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        first = json.loads(remote.stdout.readline())
        if "ready" not in first:
            raise RuntimeError(first.get("error", "remote lease not ready"))
        ready = first["ready"]
        (output / "device.json").write_text(json.dumps(ready, indent=2) + "\n")
        print(json.dumps({"lease_ready": ready}), flush=True)
        if args.preflight:
            return 0
        rpc("prepare")
        tunnel = subprocess.Popen(["ssh", "-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
                                   "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=2",
                                   "-L", f"127.0.0.1:{args.cdp_port}:127.0.0.1:{args.cdp_port}",
                                   "-R", f"127.0.0.1:{args.web_port}:127.0.0.1:{args.source_port}", "bench"])
        version = None
        for _ in range(20):
            if tunnel.poll() is not None:
                raise RuntimeError("SSH port tunnel failed")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{args.cdp_port}/json/version", timeout=2) as response:
                    version = json.load(response)
                break
            except Exception:
                time.sleep(.5)
        if not version:
            raise RuntimeError("Chrome CDP not ready")
        # The new-target endpoint returns exactly our target; never list tabs.
        browser_ws = re.sub(r"^ws://[^/]+", f"ws://127.0.0.1:{args.cdp_port}", version["webSocketDebuggerUrl"])
        create_script = r"""
const ws = new WebSocket(process.argv[1]);
const timer = setTimeout(() => { ws.close(); process.exit(2); }, 10000);
ws.onopen = () => ws.send(JSON.stringify({id:1,method:'Target.createTarget',params:{url:'about:blank'}}));
ws.onmessage = event => {
 const value=JSON.parse(event.data); if(value.id!==1)return;
 clearTimeout(timer);ws.close();
 if(value.error){console.error(JSON.stringify(value.error));process.exitCode=1;}
 else console.log(JSON.stringify({id:value.result.targetId}));
};
ws.onerror = () => {clearTimeout(timer);process.exit(3);};
"""
        created = subprocess.run(["node", "-e", create_script, browser_ws], capture_output=True, text=True, timeout=15)
        if created.returncode:
            raise RuntimeError("could not create an owned Chrome tab: " + created.stderr[:500])
        target = json.loads(created.stdout)
        rpc("target", target=target["id"])
        (output / "chrome.json").write_text(json.dumps({"browser": version.get("Browser"), "target": target["id"]}, indent=2) + "\n")
        sock_path = output / "control.sock"
        if sock_path.exists():
            raise RuntimeError("control socket already exists; choose a fresh output directory")
        server = socketserver.ThreadingUnixStreamServer(str(sock_path), Handler)
        os.chmod(sock_path, 0o600)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        environment = dict(os.environ, MG_PHONE_CONTROL_SOCKET=str(sock_path),
                           MG_PHONE_PAGE_WS=f"ws://127.0.0.1:{args.cdp_port}/devtools/page/{target['id']}",
                           MG_PHONE_TARGET_ID=target["id"], MG_PHONE_DEVICE=args.device,
                           MG_PHONE_BASE_URL=f"http://127.0.0.1:{args.web_port}",
                           MG_PHONE_CONTROL_COMMAND=str(Path(__file__).resolve()))
        if not args.command:
            raise RuntimeError("provide a runner command after --")
        command = args.command[1:] if args.command[0] == "--" else args.command
        child = subprocess.Popen(command, env=environment)
        rc = child.wait()
        return rc
    finally:
        signal.alarm(0)
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, signal.SIG_IGN)
        if child and child.poll() is None:
            child.send_signal(signal.SIGINT)
            try:
                child.wait(timeout=15)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        if server:
            server.shutdown()
            server.server_close()
            (output / "control.sock").unlink(missing_ok=True)
        if remote:
            with contextlib.suppress(Exception):
                remote.stdin.write('{"action":"finish"}\n')
                remote.stdin.flush()
                remote.stdin.close()
            try:
                for line in remote.stdout:
                    response = json.loads(line)
                    if "cleanup" in response:
                        cleanup = response["cleanup"]
                remote.wait(timeout=120)
            except Exception as error:
                print(json.dumps({"cleanup_channel_error": str(error)}), flush=True)
            if cleanup:
                (output / "cleanup.json").write_text(json.dumps(cleanup, indent=2) + "\n")
                print(json.dumps({"cleanup": cleanup}), flush=True)
        if tunnel:
            with contextlib.suppress(ProcessLookupError):
                tunnel.send_signal(signal.SIGINT)
            try:
                tunnel.wait(timeout=15)
            except subprocess.TimeoutExpired:
                tunnel.kill()
                tunnel.wait()
        if timer_was_active:
            try:
                subprocess.run(["systemctl", "--user", "start", "pixel6-battery-monitor.timer"], check=True, timeout=30)
            finally:
                for fd in reversed(locks):
                    os.close(fd)
                locks.clear()
        for fd in reversed(locks):
            os.close(fd)
        # Queue release comes last: the phone is fully done and the locks are
        # already free, so a queued consumer can be granted immediately.
        cleanup_ok = cleanup_verified(cleanup)
        try:
            settle_queue_release(queue, ready, cleanup)
            queue.save(output / "queue.json")
        except Exception as error:
            # Evidence write failure must not mask the lease outcome, but the
            # lease also cannot count as fully verified without it.
            cleanup_ok = False
            print(json.dumps({"queue_evidence_error": str(error)[:300]}), flush=True)
        if ready and not cleanup_ok:
            raise RuntimeError("phone cleanup not fully verified; inspect cleanup.json")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "control":
        control_client(sys.argv[2])
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remote", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--device", choices=("samsung", "pixel"), required=True)
    parser.add_argument("--cdp-port", type=int, default=19371)
    parser.add_argument("--web-port", type=int, default=18771)
    parser.add_argument("--source-port", type=int, default=18871)
    parser.add_argument("--output")
    parser.add_argument("--preflight", action="store_true")
    parser.add_argument("--queue-command",
                        default=json.dumps([sys.executable, str(Path.home() / ".local/lib/research-scheduling/phoneq.py")]),
                        help="JSON argv of the installed research-scheduling phoneq client")
    parser.add_argument("--queue-minutes", type=int, default=55,
                        help="queue hold minutes; must cover the whole lease, at most 60")
    parser.add_argument("--queue-wait-seconds", type=int, default=480,
                        help="how long to wait for a queued hold to be granted")
    parser.add_argument("--queue-reason", default="",
                        help="hold reason naming the reviewed account-free game lane (default supplies it)")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.remote:
        remote_guard(args)
    else:
        if not args.output:
            parser.error("--output is required")
        raise SystemExit(local_session(args))


if __name__ == "__main__":
    main()
