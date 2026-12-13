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
