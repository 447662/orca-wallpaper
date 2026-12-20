import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
import update_guard as guard


class UpdateTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.app = self.root / "Orca.exe"
        self.archive = self.root / "resources/app.asar"
        for f in [self.app, self.archive, self.root / "sidebar-wallpaper.mjs",
                  self.root / "sidebar-wallpaper.css"]:
            f.parent.mkdir(exist_ok=True)
            f.touch()
        self.shell = Mock()
        for obj, attr, value in [
            (guard, "root", self.root),
            (guard.psutil, "process_iter", Mock(return_value=[])),
            (guard.subprocess, "run", Mock(return_value=Mock(returncode=0))),
        ]:
            ctx = patch.object(obj, attr, value)
            ctx.start()
            self.addCleanup(ctx.stop)
        ctx = patch("win32com.client.Dispatch", return_value=self.shell)
        ctx.start()
        self.addCleanup(ctx.stop)

    def tick(self):
        guard.check_assets("node", self.app, scheduled=True)
        return json.loads((self.root / "update-status.json").read_text())["state"]

    def test_update(self):
        guard.check_assets("node", self.app)
        self.assertEqual(self.tick(), "verified")
        self.archive.write_bytes(b"new version")
        proc = Mock(info=dict(name="Orca.exe", exe=str(self.app)))
        proc.cmdline.return_value = ["Orca.exe", "--updated"]
        guard.psutil.process_iter.return_value = [proc]
        self.assertEqual(self.tick(), "settling")
        self.assertEqual(self.tick(), "pending")
        self.assertEqual(self.tick(), "pending")
        self.shell.Popup.assert_called_once()
        self.assertEqual(guard.subprocess.run.call_count, 1)
        proc.cmdline.return_value = ["Orca.exe", "--type=crashpad-handler"]
        self.assertEqual(self.tick(), "verified")
        self.assertEqual(self.tick(), "verified")
        self.assertEqual(guard.subprocess.run.call_count, 2)

    def test_failure(self):
        guard.subprocess.run.return_value.returncode = 3
        self.assertEqual(self.tick(), "settling")
        self.assertEqual(self.tick(), "failed")
        self.assertEqual(self.tick(), "failed")
        guard.subprocess.run.assert_called_once()

    def test_shortcuts(self):
        exe = self.root / ".venv/Scripts/pythonw.exe"
        exe.parent.mkdir(parents=True)
        exe.touch()
        (self.root / "Orca.lnk").touch()
        self.shell.SpecialFolders.return_value = str(self.root)
        s = self.shell.CreateShortcut.return_value
        s.TargetPath, s.Arguments = str(self.app), "--custom"
        guard.repair_links(self.shell, self.app)
        s.Save.assert_not_called()
        s.Arguments = ""
        guard.repair_links(self.shell, self.app)
        s.Save.assert_called_once()
        self.assertEqual(s.TargetPath, str(exe))
