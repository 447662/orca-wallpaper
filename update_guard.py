"""Optional one-shot Windows update check, also shared by the launcher."""
import json
import msvcrt
import os
import subprocess
import sys
import time
from pathlib import Path

import psutil

root = Path(__file__).resolve().parent


def running(app):
    for p in psutil.process_iter(["name", "exe"], ad_value=None):
        if (p.info["name"] or "").lower() != "orca.exe":
            continue
        if not p.info["exe"]:
            return True
        if Path(p.info["exe"]).resolve() != app:
            continue
        try:
            if "--type=crashpad-handler" not in p.cmdline():
                return True
        except psutil.NoSuchProcess:
            continue
        except psutil.AccessDenied:
            return True
    return False


def repair_links(shell, app):
    launcher = root / ".venv/Scripts/pythonw.exe"
    if not launcher.is_file():
        return
    for folder in ("Desktop", "Programs"):
        link = Path(shell.SpecialFolders(folder)) / "Orca.lnk"
        if not link.is_file():
            continue
        shortcut = shell.CreateShortcut(str(link))
        if Path(shortcut.TargetPath) == app and not shortcut.Arguments.strip():
            shortcut.TargetPath = str(launcher)
            shortcut.Arguments = '"' + str(root / "run.pyw") + '"'
            shortcut.WorkingDirectory = str(root)
            shortcut.IconLocation = str(app) + ",0"
            shortcut.Save()


def stamp(app):
    files = (app, app.parent / "resources/app.asar",
             root / "sidebar-wallpaper.mjs", root / "sidebar-wallpaper.css")
    return [[st.st_size, st.st_mtime_ns, st.st_ino] for st in map(Path.stat, files)]


def check_assets(node, app, *, scheduled=False, links=False):
    message = None
    with (root / "update.lock").open("a+b") as lock:
        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        status = root / "update-status.json"
        try:
            previous = json.loads(status.read_text())
        except (OSError, ValueError):
            previous = {}
        key = stamp(app)

        def record(state, fingerprint):
            temp = status.with_suffix(".tmp")
            temp.write_text(json.dumps(dict(state=state, key=fingerprint, time=time.time())))
            os.replace(temp, status)

        if scheduled and previous.get("key") != key:
            record("settling", key)
            return
        if links:
            import win32com.client
            repair_links(win32com.client.Dispatch("WScript.Shell"), app)
        if scheduled and previous.get("state") == "verified":
            return
        if running(app):
            if previous.get("key") == key and previous.get("state") in ("verified", "pending"):
                return
            record("pending", key)
            message = "请保存工作，从「文件 → 退出」完全退出 Orca，再使用壁纸启动入口恢复样式。"
        else:
            if scheduled:
                if previous.get("state") == "failed" and time.time()-previous["time"] < 1800:
                    return
                for p in psutil.process_iter(["name"]):
                    name = (p.info["name"] or "").lower()
                    if "orca" in name and any(s in name for s in ("setup", "install", "update")):
                        return
            if key != stamp(app) or running(app):
                return
            with (root / "startup-patch.log").open("wb") as log:
                result = subprocess.run([node, str(root / "sidebar-wallpaper.mjs"), "--startup"],
                                        cwd=root, stdout=log, stderr=subprocess.STDOUT,
                                        creationflags=subprocess.CREATE_NO_WINDOW, timeout=60)
            if result.returncode:
                record("failed", key)
                if not scheduled or previous.get("state") != "failed":
                    message = "壁纸补丁未完全生效，请检查 startup-patch.log。"
            else:
                record("verified", stamp(app))
    if message:
        import win32com.client
        win32com.client.Dispatch("WScript.Shell").Popup(message, 20, "Wallpaper Engine for Orca", 48)
