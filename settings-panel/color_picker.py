from pathlib import Path
import sys, io, http.client, json


from PIL import Image, ImageOps

base = Path(__file__).resolve().parent.parent
if not (base / 'stream-id').is_file():
    base = Path.home() / 'orca-wallpaper'

def wallpaper():
    try:
        port = json.loads((base/'live-status.json').read_text())['port']
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if type(port) is not int or port not in (39281,38281,37281,36281): return None
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        conn.request("GET", "/" + (base/"stream-id").read_text().strip())
        r = conn.getresponse()
        if r.status == 200:
            for _ in range(8):
                line = r.readline(256)
                if line.lower().startswith(b"content-length:"):
                    length = int(line.split(b":")[1])
                    if 0 < length <= 16000000 and r.readline(4).strip() == b"":
                        return Image.open(io.BytesIO(r.read(length))).convert("RGB")
    except Exception:
        pass
    finally:
        conn.close()
    return Image.open(base/"live-frame.jpg").convert("RGB")


from PySide6.QtCore import Qt, QRectF, QPointF, QEvent, QTimer
from PySide6.QtGui import QColor, QPainter, QPen, QLinearGradient, QPainterPath, QCursor, QImage
from PySide6.QtWidgets import QApplication, QDialog, QPushButton, QLineEdit, QMenu, QFileDialog, QToolTip
import re

class Picker(QDialog):
    def __init__(self, initial):
        super().__init__(None, Qt.Tool | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint)
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setWindowTitle("Orca · 选色")
        self.setFixedSize(320, 360)
        self.setMouseTracking(True)
        self.setStyleSheet("""
          QPushButton,QLineEdit,QMenu {font: 13px 'Microsoft YaHei UI'; color:#263444; background:#fff; border:1px solid #d9dfe6; border-radius:14px;}
          QPushButton:hover {background:#edf3fb;}
          QLineEdit {font: 14px Consolas; padding-left:31px;}
          QLineEdit:focus {border-color:#438bde;}
          QPushButton#ok {background:#236dc4; color:white; border:none; font:bold 17px 'Segoe UI Symbol';}
          QPushButton#ok:hover {background:#165aa7;}
          QMenu {padding:4px;border-radius:6px;}
          QMenu::item {padding:6px 16px;}
          QMenu::item:selected {background:#e4efff;border-radius:4px;}
        """)
        self.source=QPushButton("自定义  ⌄", self)
        self.source.setGeometry(11,10,96,30)
        self.source.setAutoDefault(False)
        self.source.clicked.connect(self.menu)
        self.edit=QLineEdit(self)
        self.edit.setGeometry(115,10,151,30)
        self.edit.setMaxLength(7)
        self.edit.textEdited.connect(self.typed)
        self.edit.setPlaceholderText("#RRGGBB")
        self.dot=QPushButton(self.edit)
        self.dot.setGeometry(9,6,18,18)
        self.dot.setAutoDefault(False)
        self.dot.setToolTip("恢复初始颜色")
        self.dot.clicked.connect(lambda:self.set_color(QColor(initial)))
        self.ok=QPushButton("✓",self)
        self.ok.setObjectName("ok")
        self.ok.setGeometry(276,10,32,30)
        self.ok.setToolTip("确认选色（Enter），按 Esc 取消")
        self.ok.setDefault(True)
        self.ok.clicked.connect(self.confirm)
        self.photo=None
        self.drag=None
        self.mark=None
        self.busy=False
        self.h=210/360
        self.set_color(QColor(initial))

    def set_color(self,c,write=True):
        if c.hsvHueF()>=0:self.h=c.hsvHueF()
        self.s,self.v=c.hsvSaturationF(),c.valueF()
        self.refresh(write)

    def refresh(self,write=True):
        self.hex=QColor.fromHsvF(self.h,self.s,self.v).name().upper()
        if write:self.edit.setText(self.hex)
        self.ok.setEnabled(True)
        self.dot.setStyleSheet("background:"+self.hex+";border:1px solid rgba(0,0,0,35);border-radius:9px;")
        self.update()

    def typed(self,text):
        if re.fullmatch('#?[0-9a-fA-F]{6}',text):
            self.set_color(QColor('#'+text[-6:]),False)
        else:self.ok.setEnabled(False)

    def confirm(self):
        if self.ok.isEnabled():self.accept()

    def menu(self):
        self.busy=True
        try:
            menu=QMenu(self)
            plain=menu.addAction("自定义")
            live=menu.addAction("从当前壁纸取色")
            file=menu.addAction("从图片取色…")
            menu.addSeparator()
            cancel=menu.addAction("取消选色")
            item=menu.exec(self.source.mapToGlobal(self.source.rect().bottomLeft()))
            if item==cancel:return self.reject()
            if not item:return
            if item==plain:return self.plain()
            if item==live:
                img=wallpaper()
            elif item==file:
                name,_=QFileDialog.getOpenFileName(self,"打开图片取色","","图片 (*.png *.jpg *.jpeg *.webp *.bmp *.gif)")
                if not name:return
                with Image.open(name) as src:
                    if src.width*src.height>50000000:raise ValueError()
                    img=ImageOps.exif_transpose(src).convert("RGB")
            else:return
            self.load_image(img)
        except Exception:
            QToolTip.showText(self.mapToGlobal(self.source.pos()),"无法读取图片，请重试或选择其他图片",self)
        finally:
            self.busy=False
            self.activateWindow()

    def load_image(self,img):
        self.photo=QImage(img.tobytes(),img.width,img.height,img.width*3,QImage.Format_RGB888).copy()
        scale=min(300/img.width,264/img.height)
        w,h=img.width*scale,img.height*scale
        self.area=QRectF(160-w/2,181-h/2,w,h)
        self.source.setText("图片取色  ⌄")
        self.mark=None
        self.update()

    def plain(self):
        self.photo=None
        self.source.setText("自定义  ⌄")
        self.update()

    def paintEvent(self,event):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.setPen(QPen(QColor("#d8dee5"),1))
        p.setBrush(QColor("#fcfcfd"))
        p.drawRoundedRect(QRectF(1,1,318,358),16,16)
        clip=QPainterPath()
        clip.addRoundedRect(QRectF(10,49,300,300),12,12)
        p.setClipPath(clip)
        box=QRectF(10,49,300,264)
        if self.photo:
            p.fillRect(box,QColor("#232933"))
            p.drawImage(self.area,self.photo)
            point=self.mark
        else:
            grad=QLinearGradient(10,0,310,0)
            grad.setColorAt(0,Qt.white)
            grad.setColorAt(1,QColor.fromHsvF(self.h,1,1))
            p.fillRect(box,grad)
            shade=QLinearGradient(0,49,0,313)
            shade.setColorAt(0,QColor(0,0,0,0))
            shade.setColorAt(1,Qt.black)
            p.fillRect(box,shade)
            point=QPointF(10+300*self.s,49+264*(1-self.v))
        hue=QLinearGradient(10,0,310,0)
        for n in range(7):hue.setColorAt(n/6,QColor.fromHsvF(n/6,1,1))
        p.fillRect(QRectF(10,313,300,36),hue)
        for pos,color in [(point,QColor(self.hex)),(QPointF(10+300*self.h,331),QColor.fromHsvF(self.h,1,1))]:
            if pos is None:continue
            p.setBrush(color)
            p.setPen(QPen(QColor(0,0,0,65),5))
            p.drawEllipse(pos,14,14)
            p.setPen(QPen(Qt.white,3))
            p.drawEllipse(pos,14,14)
        p.end()

    def mousePressEvent(self,e):
        if e.button()==Qt.RightButton:return self.reject()
        if e.button()!=Qt.LeftButton:return
        pos=e.position()
        if QRectF(10,49,300,300).contains(pos):
            self.drag='hue' if pos.y()>=313 else 'field'
            self.mouseMoveEvent(e)
        else:
            self.drag='move'
            self.offset=e.globalPosition().toPoint()-self.pos()

    def mouseMoveEvent(self,e):
        pos=e.position()
        self.setCursor(Qt.CrossCursor if pos.y()>=49 else Qt.ArrowCursor)
        if not self.drag:return
        if self.drag=='move':return self.move(e.globalPosition().toPoint()-self.offset)
        x=max(0,min(1,(pos.x()-10)/300))
        if self.drag=='hue':
            if self.photo:self.plain()
            self.h=x
        elif self.photo:
            if not self.area.contains(pos):return
            self.mark=pos
            px=int((pos.x()-self.area.left())/self.area.width()*self.photo.width())
            py=int((pos.y()-self.area.top())/self.area.height()*self.photo.height())
            return self.set_color(self.photo.pixelColor(min(px,self.photo.width()-1),min(py,self.photo.height()-1)))
        else:
            self.s=x
            self.v=max(0,min(1,1-(pos.y()-49)/264))
        self.refresh()

    def mouseReleaseEvent(self,e):
        self.drag=None

    def event(self,e):
        if e.type()==QEvent.WindowDeactivate and not getattr(self,'busy',True) and self.isVisible():
            QTimer.singleShot(140,self.dismiss)
        return super().event(e)

    def dismiss(self):
        if not self.busy and not self.isActiveWindow():self.reject()

def main():
    app=QApplication(sys.argv)
    w=Picker(sys.argv[1])
    pos=QCursor.pos()
    bounds=(app.screenAt(pos) or app.primaryScreen()).availableGeometry()
    x=max(bounds.left(),min(pos.x()-287,bounds.right()-w.width()))
    y=pos.y()+16 if pos.y()+w.height()+16<=bounds.bottom() else max(bounds.top(),pos.y()-w.height()-16)
    w.move(x,y)
    QTimer.singleShot(60,w.activateWindow)
    if w.exec()==QDialog.Accepted:sys.stdout.write(w.hex)

if __name__=="__main__":main()
