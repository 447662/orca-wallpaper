"""Manual Windows launcher. Check compatible assets before a cold start."""
import json
import msvcrt
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

import psutil

root = Path(__file__).resolve().parent


def check_assets(node, app):
    if any(p.info["exe"] and Path(p.info["exe"]).name.lower() == "orca.exe"
           and Path(p.info["exe"]).resolve() == app
           for p in psutil.process_iter(["exe"], ad_value=None)):
        return
    with (root / "startup-patch.log").open("wb") as log:
        result = subprocess.run([node, str(root / "sidebar-wallpaper.mjs"), "--startup"],
                                cwd=root, stdout=log, stderr=subprocess.STDOUT,
                                creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        import ctypes
        ctypes.windll.user32.MessageBoxW(
            None, "壁纸补丁未完全生效。请检查 startup-patch.log。关闭此提示后将继续启动 Orca。",
            "Wallpaper Engine for Orca", 0x30)


def main():
    cfg = json.loads((root / "machine.json").read_text(encoding="utf-8-sig"))
    app = (Path(cfg["orcaDir"]) / "Orca.exe").resolve(strict=True)
    node = shutil.which("node.exe")
    if not node or not (root / "stream-id").exists():
        raise RuntimeError("Complete INSTALL.md first")
    with (root / "run.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            # Only raise the existing Orca window.
            subprocess.Popen([str(app)], cwd=app.parent)
            return
        check_assets(node, app)
        if (root / "live-request.json").exists():
            subprocess.Popen([sys.executable, str(root / "live.py")], cwd=root,
                             creationflags=subprocess.CREATE_NO_WINDOW)
            time.sleep(1)
        subprocess.Popen([str(app)], cwd=app.parent)
        missing = 0
        while missing < 5:
            time.sleep(2)
            if not any(p.info["exe"] and Path(p.info["exe"]).name.lower() == "orca.exe"
                       and Path(p.info["exe"]).resolve() == app
                       for p in psutil.process_iter(["exe"], ad_value=None)):
                missing += 1
                continue
            missing = 0
            with (root / "last-tick.log").open("wb") as log:
                subprocess.run([node, str(root / "sync.mjs"), "--once"], cwd=root,
                               stdout=log, stderr=subprocess.STDOUT,
                               creationflags=subprocess.CREATE_NO_WINDOW, timeout=60)
            time.sleep(13)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        (root / "startup-errors.log").write_text(traceback.format_exc(), encoding="utf-8")
        raise
