"""Safety regression tests; no device, SSH, ledger or live lock access."""
import argparse
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("phone_session", Path(__file__).parents[1] / "scripts/phone-session.py")
phone = importlib.util.module_from_spec(spec)
spec.loader.exec_module(phone)

HOLD = "pixel-" + "a" * 32


class PhoneQueueTests(unittest.TestCase):
    @contextlib.contextmanager
    def driven(self, steps, **kwargs):
        calls = []

        queue = phone.PhoneQueue(["phoneq"], kwargs.pop("device", "pixel"),
                                 kwargs.pop("reason", "game lane"), kwargs.pop("minutes", 55),
                                 kwargs.pop("wait_seconds", 5))
        self.assertFalse(kwargs, "unused driver kwargs")

        def run(argv, capture_output=True, text=True, timeout=None):
            cli = argv[len(queue.command):]
            calls.append(list(cli))
            step = steps[len(calls) - 1]
            if isinstance(step, Exception):
                raise step
            return subprocess.CompletedProcess(argv, 0, json.dumps(step), "")
        # The patches must stay active while the test exercises the queue, so
        # no test ever reaches the real phoneq client or the live Budget.
        with patch.object(phone.subprocess, "run", side_effect=run), \
             patch.object(phone.time, "sleep"):
            yield queue, calls

    def test_granted_hold_roundtrips_request_and_release(self):
        with self.driven([
            {"id": HOLD, "state": "held", "phone": "pixel"},
            {"id": HOLD, "state": "released"},
        ]) as (queue, calls):
            self.assertEqual(queue.acquire(), HOLD)
            self.assertEqual(queue.release("done")["state"], "released")
            self.assertEqual(calls, [["request", "--phone", "pixel", "--reason", "game lane", "--minutes", "55"],
                                     ["release", HOLD]])
            self.assertEqual(queue.released, "done")
            self.assertIsNone(queue.release("again"), "second release must be a no-op")
            self.assertEqual(len(calls), 2)

    def test_queued_hold_polls_status_until_granted(self):
        with self.driven([
            {"id": HOLD, "state": "yielding"},
            {"phones": [{"phone": "pixel", "state": "yielding",
                         "current": {"id": "samsung-" + "b" * 32, "kind": "human"}}]},
            {"phones": [{"phone": "pixel", "state": "held",
                         "current": {"id": HOLD, "kind": "human"}}]},
            {"id": HOLD, "state": "released"},
        ]) as (queue, calls):
            self.assertEqual(queue.acquire(), HOLD)
            self.assertTrue(any(event.get("granted") for event in queue.events))
            self.assertEqual(calls[1][0], "status")
            queue.release("done")
            self.assertEqual(calls[3], ["release", HOLD])

    def test_unavailable_status_entries_are_retried(self):
        with self.driven([
            {"id": HOLD, "state": "yielding"},
            {"phones": [{"phone": "pixel", "state": "unavailable"}]},
            {"phones": [{"phone": "pixel", "state": "held",
                         "current": {"id": HOLD, "kind": "human"}}]},
            {"id": HOLD, "state": "released"},
        ]) as (queue, calls):
            self.assertEqual(queue.acquire(), HOLD)
            self.assertEqual([call[0] for call in calls[1:]], ["status", "status"])

    def test_wait_deadline_releases_a_still_queued_hold(self):
        with self.driven([
            {"id": HOLD, "state": "yielding"},
            {"id": HOLD, "state": "released"},
        ], wait_seconds=0) as (queue, calls):
            with self.assertRaisesRegex(RuntimeError, "not granted"):
                queue.acquire()
            queue.release("gave up")
            self.assertEqual(calls[-1], ["release", HOLD])

    def test_hold_that_vanished_from_the_queue_refuses(self):
        for state in ("idle", "running"):
            with self.driven([
                {"id": HOLD, "state": "yielding"},
                {"phones": [{"phone": "pixel", "state": state,
                             "current": {"id": "lane-x", "kind": "research"}}]},
            ]) as (queue, _):
                with self.assertRaisesRegex(RuntimeError, "no longer pending"):
                    queue.acquire()

    def test_unverified_closure_refuses_the_lease(self):
        with self.driven([
            {"id": HOLD, "state": "held", "closure_verified": False},
            {"id": HOLD, "state": "released"},
        ]) as (queue, calls):
            with self.assertRaisesRegex(RuntimeError, "closure"):
                queue.acquire()
            queue.release("refused")
            self.assertEqual(calls[-1], ["release", HOLD])

    def test_unknown_request_outcome_keeps_the_hold_id_for_recovery(self):
        with self.driven([
            {"id": HOLD, "state": "unavailable",
             "warning": "Request outcome unknown. Check status before requesting again."},
        ]) as (queue, _):
            with self.assertRaisesRegex(RuntimeError, "outcome unknown"):
                queue.acquire()
            self.assertEqual(queue.hold_id, HOLD)

    def test_unreachable_queue_client_refuses(self):
        with self.driven([FileNotFoundError(2, "no phoneq")]) as (queue, calls):
            with self.assertRaisesRegex(RuntimeError, "unavailable"):
                queue.acquire()
            self.assertIsNone(queue.hold_id)
            self.assertEqual([call[0] for call in calls], ["request"])

    def test_hold_minutes_and_reason_bounds(self):
        for minutes in (0, 61, -5):
            with self.driven([], minutes=minutes) as (queue, calls):
                with self.assertRaisesRegex(RuntimeError, "60 minutes"):
                    queue.acquire()
                self.assertEqual(calls, [])
        with self.driven([], reason="   ") as (queue, calls):
            with self.assertRaisesRegex(RuntimeError, "reason"):
                queue.acquire()
            self.assertEqual(calls, [])

    def test_long_reason_is_truncated_to_the_queue_limit(self):
        with self.driven([
            {"id": HOLD, "state": "held"},
            {"id": HOLD, "state": "released"},
        ], reason="x" * 500) as (queue, calls):
            queue.acquire()
            self.assertLessEqual(len(calls[0][4]), 400)

    def test_settle_policy_releases_clean_and_refused_leases(self):
        clean = {"target_closed": True, "settings_restored": True, "launcher": True,
                 "ports_removed": True, "locks_released": True, "errors": []}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "queue.json"
            with self.driven([
                {"id": HOLD, "state": "held"},
                {"id": HOLD, "state": "released"},
            ]) as (queue, _):
                queue.acquire()
                self.assertTrue(phone.settle_queue_release(queue, ready={"model": "x"}, cleanup=clean))
                queue.save(path)
                saved = json.loads(path.read_text())
                self.assertEqual(saved["released"], "lease complete; cleanup verified")
                self.assertEqual(saved["holdId"], HOLD)

            with self.driven([
                {"id": HOLD, "state": "held"},
                {"id": HOLD, "state": "released"},
            ]) as (refused, calls):
                refused.acquire()
                # Nothing was ever touched, so the hold is released even though
                # no cleanup could be verified; only a reached device gates the
                # raise on the returned verdict.
                self.assertFalse(phone.settle_queue_release(refused, ready=None, cleanup=None))
                self.assertEqual(calls[-1], ["release", HOLD])
                self.assertEqual(refused.released, "lease refused before device contact")

    def test_settle_policy_leaves_unverified_cleanup_to_expire(self):
        dirty = {"target_closed": False, "settings_restored": True, "launcher": True,
                 "ports_removed": True, "locks_released": True, "errors": ["close target: timeout"]}
        with self.driven([
            {"id": HOLD, "state": "held"},
        ]) as (queue, calls):
            queue.acquire()
            self.assertFalse(phone.settle_queue_release(queue, ready={"model": "x"}, cleanup=dirty))
            self.assertEqual([call[0] for call in calls], ["request"], "no release call may be made")
            self.assertTrue(queue.released.startswith("left-to-expire"))
            self.assertFalse(phone.settle_queue_release(queue, ready={"model": "x"}, cleanup=dirty),
                             "dirty phone must stay unverified")





class PhoneLeaseTests(unittest.TestCase):
    def test_existing_lock_is_nonblocking_and_inode_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.lock"
            path.write_text("existing")
            inode = path.stat().st_ino
            first = phone.take_lock(path)
            try:
                with self.assertRaises(BlockingIOError):
                    phone.take_lock(path)
                self.assertEqual(path.stat().st_ino, inode)
                self.assertEqual(path.read_text(), "existing")
            finally:
                os.close(first)
            os.close(phone.take_lock(path))

    def test_unclosed_research_reservation_refuses(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "ledger.json"
            path.write_text(json.dumps({"sessions": {"reserved": {"closure": False}}}))
            with self.assertRaisesRegex(RuntimeError, "unclosed"):
                phone.checked_ledger(path)

    def fake_guard(self, fault=None, temperature=324, commands=None):
        original = {"system:font_scale": "1.0", "system:accelerometer_rotation": "1",
                    "system:user_rotation": "0", "system:screen_off_timeout": "30000",
                    "global:stay_on_while_plugged_in": "15"}
        settings = dict(original)
        calls = []

        def fake_run(argv, **kwargs):
            self.assertEqual(argv[:5], ["adb", "-P", "5038", "-s", "21051FDF600DQ9"])
            cmd = argv[5:]
            calls.append(cmd)
            if cmd == ["reverse", "--no-rebind", "tcp:18772", "tcp:18772"] and fault == "reverse":
                return subprocess.CompletedProcess(argv, 1, "", "reverse refused")
            result = ""
            if cmd == ["get-state"]:
                result = "device"
            elif cmd == ["shell", "dumpsys", "battery"]:
                # Samsung battery history can contain old readings: use anchored current field.
                result = f"  temperature: {temperature}\nold event temperature:999\n"
            elif cmd == ["shell", "dumpsys", "trust"]:
                result = "deviceLocked=false"
            elif cmd == ["shell", "dumpsys", "activity", "activities"]:
                result = "topResumedActivity=ActivityRecord com.google.android.apps.nexuslauncher/.Launcher"
            elif cmd[:3] == ["shell", "settings", "get"]:
                result = settings[cmd[3] + ":" + cmd[4]]
            elif cmd[:3] == ["shell", "settings", "put"]:
                settings[cmd[3] + ":" + cmd[4]] = cmd[5]
            return subprocess.CompletedProcess(argv, 0, result, "")

        out = io.StringIO()
        args = argparse.Namespace(device="pixel", cdp_port=19372, web_port=18772)
        with tempfile.TemporaryDirectory() as directory, patch.object(phone.Path, "home", return_value=Path(directory)), \
             patch.object(phone, "window_open", return_value=True), patch.object(phone.subprocess, "run", side_effect=fake_run), \
             patch.object(phone.time, "sleep"), patch.object(phone.sys, "stdin", io.StringIO(commands or '{"action":"prepare"}\n{"action":"finish"}\n')), \
             contextlib.redirect_stdout(out):
            phone.remote_guard(args)
        return original, settings, calls, [json.loads(line) for line in out.getvalue().splitlines()]

    def test_prepare_failure_restores_all_settings_and_only_owned_port(self):
        original, settings, calls, events = self.fake_guard(fault="reverse")
        self.assertEqual(settings, original)
        self.assertIn(["forward", "--remove", "tcp:19372"], calls)
        self.assertNotIn(["reverse", "--remove", "tcp:18772"], calls)
        cleanup = events[-1]["cleanup"]
        self.assertTrue(cleanup["settings_restored"])
        self.assertTrue(cleanup["launcher"])
        self.assertFalse(cleanup["errors"])

    def test_hot_phone_never_receives_input_or_setting_changes(self):
        _, _, calls, events = self.fake_guard(temperature=420)
        self.assertIn("thermal", events[0]["error"])
        self.assertFalse(any(c[:2] == ["shell", "input"] or c[:3] == ["shell", "settings", "put"] for c in calls))

    def test_offline_origin_removal_does_not_remove_unowned_rule_on_cleanup(self):
        _, _, calls, events = self.fake_guard(commands='{"action":"prepare"}\n{"action":"offline"}\n{"action":"finish"}\n')
        self.assertEqual(calls.count(["reverse", "--remove", "tcp:18772"]), 1)
        self.assertTrue(any(event.get("originDisconnected") for event in events))
        self.assertTrue(events[-1]["cleanup"]["ports_removed"])

    def test_offline_origin_can_be_restored_and_cleaned_up(self):
        _, _, calls, events = self.fake_guard(commands='{"action":"prepare"}\n{"action":"offline"}\n{"action":"online"}\n{"action":"finish"}\n')
        self.assertEqual(calls.count(["reverse", "--no-rebind", "tcp:18772", "tcp:18772"]), 2)
        self.assertEqual(calls.count(["reverse", "--remove", "tcp:18772"]), 2)
        self.assertFalse(events[-1]["cleanup"]["errors"])


if __name__ == "__main__":
    unittest.main()
