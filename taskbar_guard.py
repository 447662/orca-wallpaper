"""Maintain only the dedicated Orca Wallpaper Engine pop-outs."""
import ctypes, json, threading, time
from pathlib import Path
root=Path(__file__).resolve().parent
import win32gui as gui, win32process, psutil

def matches(h,exe):
 try:
  return (gui.GetClassName(h)=='WPEOverlappedWallpaper'
          and gui.GetWindowText(h)=='OrcaLiveWallpaper'
          and Path(psutil.Process(win32process.GetWindowThreadProcessId(h)[1]).exe())==exe)
 except (gui.error,psutil.Error,OSError):
  return False

def apply_style(h,exe):
 try:
  if not matches(h,exe) or ctypes.windll.user32.IsHungAppWindow(h):return
  style=gui.GetWindowLong(h,-20)
  target=(style|0x80)&~0x40000
  if style==target:return
  visible=gui.IsWindowVisible(h)
  if visible:gui.ShowWindow(h,0)
  try:
   if matches(h,exe):
    gui.SetWindowLong(h,-20,target)
    gui.SetWindowPos(h,0,0,0,0,0,0x4037)
  finally:
   if visible and matches(h,exe):ctypes.windll.user32.ShowWindowAsync(h,4)
 except (gui.error,OSError):pass

def watch():
 import pythoncom
 from win32com.shell import shell
 pythoncom.CoInitialize()
 jobs={};due={};last=None
 try:
  while True:
   try:
    req=root/'live-request.json'
    stamp=req.stat().st_mtime_ns
    if last!=stamp:
     exe=Path(json.loads(req.read_text(encoding="utf-8-sig"))['engine'])
     if not exe.is_absolute() or exe.name.lower()!='wallpaper64.exe':raise ValueError('Invalid engine path')
     last=stamp
    found=set()
    def inspect(h,_):
     if matches(h,exe):found.add(h)
    gui.EnumWindows(inspect,None)
    for h in list(due):
     if h not in found:del due[h]
    jobs={h:j for h,j in jobs.items() if j.is_alive()}
    for h in found:
     flags=gui.GetWindowLong(h,-20)
     # Never wait on the render thread or its cross-process window calls.
     if flags&0x40080!=0x80 and h not in jobs and len(jobs)<4:
      jobs[h]=threading.Thread(target=apply_style,args=(h,exe),daemon=True)
      jobs[h].start()
     now=time.monotonic()
     if now>=due.get(h,0) and matches(h,exe):
      delay=5 if h in due else .35
      due[h]=now+delay
      bar=pythoncom.CoCreateInstance(shell.CLSID_TaskbarList,None,pythoncom.CLSCTX_INPROC_SERVER,shell.IID_ITaskbarList)
      bar.HrInit()
      bar.DeleteTab(h)
    time.sleep(.25)
   except Exception as err:
    (root/'taskbar-error.log').write_text(type(err).__name__,encoding='utf8')
    time.sleep(1)
 finally:pythoncom.CoUninitialize()
