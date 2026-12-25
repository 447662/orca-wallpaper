"""Local-only stream of the dedicated Wallpaper Engine pop-out."""
import msvcrt,socket
import os,sys,ctypes,time,json,threading,subprocess,secrets,traceback
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
root=Path(__file__).resolve().parent
os.chdir(root)
app=(Path(json.loads((root/'machine.json').read_text(encoding='utf-8-sig'))['orcaDir'])/'Orca.exe').resolve()
lock=open('live.lock','a+b')
lock.seek(0)
msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
import win32gui as gui,win32process,psutil
ctypes.windll.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
from taskbar_guard import watch
import cv2
from windows_capture import WindowsCapture
cv2.setNumThreads(2)
name='OrcaLiveWallpaper'
frame=b''
seq=0
clients=0
route='/'+(root/'stream-id').read_text().strip()
if len(route)!=49 or any(c not in '0123456789abcdef' for c in route[1:]):raise ValueError('Invalid stream-id')
class Stream(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  global clients
  if self.path.split('?')[0]!=route or self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}' or clients>=6:
   self.send_error(404);return
  self.send_response(200)
  self.send_header('Content-Type','multipart/x-mixed-replace; boundary=orcaFrame')
  self.send_header('Cache-Control','no-store')
  self.end_headers()
  clients+=1
  try:
   prev=None
   while True:
    data=frame
    if data and data is not prev:
     self.wfile.write(b'--orcaFrame\r\nContent-Type: image/jpeg\r\nContent-Length: '+str(len(data)).encode()+b'\r\n\r\n'+data+b'\r\n')
     prev=data
    time.sleep(.015)
  except OSError:pass
  finally: clients-=1

def window(exe):
 h=gui.FindWindow('WPEOverlappedWallpaper',name)
 if h and Path(psutil.Process(win32process.GetWindowThreadProcessId(h)[1]).exe())==exe:return h
 return 0

def client_box(h,w,hgt):
 # WGC can report either the visible DWM bounds or the full window.
 ctypes.windll.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
 outer=gui.GetWindowRect(h)
 _,_,cw,ch=gui.GetClientRect(h)
 if min(cw,ch)<=0:return None
 x,y=gui.ClientToScreen(h,(0,0))
 if (w,hgt)==(cw,ch):return (0,0,cw,ch)
 if outer==(x,y,x+cw,y+ch) and not gui.GetWindowLong(h,-16)&0x00c40000:
  return (0,0,w,hgt)
 rect=(ctypes.c_long*4)()
 bounds=[outer]
 if ctypes.windll.dwmapi.DwmGetWindowAttribute(h,9,ctypes.byref(rect),ctypes.sizeof(rect))==0:
  bounds.insert(0,tuple(rect))
 for l,t,r,b in bounds:
  if (r-l,b-t)==(w,hgt) and l<=x and t<=y and x+cw<=r and y+ch<=b:
   return (x-l,y-t,cw,ch)
 return None # stale frame during a size/DPI change

def capture(h,width,height):
 # Strip decorations only from the private, verified WPE render window.
 style=gui.GetWindowLong(h,-16)
 gui.SetWindowLong(h,-16,style & ~0x00c40000) # WS_CAPTION | WS_THICKFRAME
 gui.SetWindowPos(h,0,0,0,width,height,0x36) # FRAMECHANGED, no move/activate/z-order
 cap=WindowsCapture(cursor_capture=False,window_hwnd=h,minimum_update_interval=33)
 last=0
 previous=None
 @cap.event
 def on_frame_arrived(f,control):
  global frame,seq
  nonlocal last,previous
  if not clients and time.monotonic()-last<.25:return
  last=time.monotonic()
  try:box=client_box(h,f.width,f.height)
  except gui.error:return
  if not box:return
  x,y,cw,ch=box
  img=f.frame_buffer[y:y+ch,x:x+cw,:3]
  if img.shape[:2]!=(ch,cw):return
  if previous!=box:
   save('capture-size.json',json.dumps(dict(frame=[f.width,f.height],client=box)).encode())
   previous=box
  ok,buf=cv2.imencode('.jpg',img,[cv2.IMWRITE_JPEG_QUALITY,90])
  if ok:
   frame=buf.tobytes();seq+=1
 @cap.event
 def on_closed():pass
 return cap.start_free_threaded()

def save(file,data):
 tmp=root/(file+'.tmp')
 tmp.write_bytes(data)
 for attempt in range(10):
  try:
   tmp.replace(root/file)
   return
  except PermissionError:
   if attempt==9:raise
   time.sleep(.03)

class Media:
 def __init__(self,source):
  self.done=threading.Event()
  self.src=source
  self.thread=threading.Thread(target=self.play,daemon=True)
  self.thread.start()
 def stop(self):
  self.done.set()
  self.thread.join(4)
 def play(self):
  global seq,frame
  cap=cv2.VideoCapture(str(self.src),cv2.CAP_FFMPEG)
  fps=cap.get(cv2.CAP_PROP_FPS) or 30
  begin=time.monotonic()
  index=0
  try:
   while not self.done.is_set():
    if not cap.grab():
     if not index:return
     cap.set(cv2.CAP_PROP_POS_FRAMES,0)
     begin=time.monotonic()
     index=0
     continue
    index+=1
    if begin+index/fps < time.monotonic()-.04:continue
    ok,img=cap.retrieve()
    if not ok:return
    ok,buf=cv2.imencode('.jpg',img,[cv2.IMWRITE_JPEG_QUALITY,90])
    if ok and not self.done.is_set():
     frame=buf.tobytes();seq+=1
    self.done.wait(max(0,begin+index/fps-time.monotonic()))
    while not clients and index>=4 and not self.done.wait(.2):begin=time.monotonic()-index/fps
  finally:cap.release()

def run():
 global frame,seq
 for port in (39281,38281,37281,36281):
  server=ThreadingHTTPServer(('127.0.0.1',port),Stream,bind_and_activate=False)
  try:
   server.allow_reuse_address=False
   server.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
   server.server_bind();server.server_activate()
   break
  except OSError as e:
   server.server_close()
   if getattr(e,'winerror',None) not in (10013,10048):raise
 else:
  save('live-status.json',json.dumps(dict(key=None,error='ports-unavailable',time=time.time())).encode())
  raise OSError('No available wallpaper stream port')
 threading.Thread(target=server.serve_forever,daemon=True).start()
 threading.Thread(target=watch,daemon=True).start()
 current=None;control=None;h=0;exe=None;missing=0
 try:
  while True:
   try:
    req=json.loads(Path('live-request.json').read_text(encoding='utf-8-sig'))
    exe=Path(req['engine'])
    if exe.name.lower()!='wallpaper64.exe' or not exe.is_absolute():raise ValueError('Invalid engine path')
    if not any(p.info['name']=='Orca.exe' and p.info['exe'] and Path(p.info['exe']).resolve()==app for p in psutil.process_iter(['name','exe'],ad_value=None)):
     missing+=1
     if missing>15:break
    else:missing=0
    if current!=req['key'] or (h and window(exe)!=h):
     if control:control.stop();control=None
     source=Path(req['source'])
     if not source.is_file() or source.suffix.lower() not in ['.pkg','.html','.htm','.mp4','.mkv','.webm','.mov','.avi','.m4v','.jpg','.png','.jpeg','.gif','.webp','.bmp','.json']:raise ValueError('unsupported source')
     width,height=req['size']
     start=seq
     if source.suffix.lower() in ['.jpg','.jpeg','.png','.bmp','.webp']:
      old=window(exe)
      if old:gui.PostMessage(old,16,0,0)
      h=0
      img=cv2.imread(str(source))
      if img is None:raise ValueError('Unreadable image')
      frame=cv2.imencode('.jpg',img,[cv2.IMWRITE_JPEG_QUALITY,95])[1].tobytes()
      seq+=1
     elif source.suffix.lower() in ['.mp4','.mkv','.webm','.mov','.avi','.m4v','.gif']:
      old=window(exe)
      if old:gui.PostMessage(old,16,0,0)
      h=0
      control=Media(source)
     else:
      subprocess.Popen([str(exe),'-control','openWallpaper','-file',str(source),'-playInWindow',name,'-width',str(width),'-height',str(height),'-x','25000','-y','25000'],creationflags=subprocess.CREATE_NO_WINDOW)
      until=time.monotonic()+8
      while True:
       h=window(exe)
       if h and gui.IsWindowVisible(h) and not ctypes.windll.user32.IsHungAppWindow(h):
        if gui.GetWindowLong(h,-20)&0x40080==0x80:break
        if time.monotonic()>=until:break
       if time.monotonic()>=until:raise RuntimeError('no responsive wallpaper popout')
       time.sleep(.05)
      time.sleep(.25)
      control=capture(h,width,height)
     for i in range(65):
      time.sleep(.1)
      if not control or (seq-start>=3 and len(frame)>5000):break
     if seq==start:raise RuntimeError('no rendered frames')
     if control and not json.loads(req['key'])[-1]:control.stop();control=None
     save('live-frame.jpg',frame)
     current=req['key']
    save('live-status.json',json.dumps(dict(key=current,port=port,frames=seq,clients=clients,pid=os.getpid(),time=time.time())).encode())
   except Exception:
    Path('live-error.log').write_text(traceback.format_exc(),encoding='utf8')
    save('live-status.json',json.dumps(dict(key=None,pid=os.getpid(),time=time.time())).encode())
    current=None;time.sleep(2)
   time.sleep(.5)
 finally:
  if control:control.stop()
  if h and window(exe)==h:gui.PostMessage(h,16,0,0)
if __name__=='__main__':run()
