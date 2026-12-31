"""Read only the companion's current wallpaper. Return colors and statistics, never pixels."""
import colorsys
import http.client
import io
import json
from pathlib import Path
import re
import sys
import time

import numpy as np
from PIL import Image, ImageOps

# Soft high-contrast pairs, grouped by the chroma of the visible wallpaper.
# Each tuple contains light primary/secondary, then dark primary/secondary.
PAIRS = {
    'neutral': ('#F7F8FA', '#DFE3EA', '#12151A', '#343941'),
    'sky': ('#F1F9FF', '#D6E8F6', '#0C1726', '#2D4050'),
    'mint': ('#F0FCF6', '#D5EDE3', '#0D1C19', '#30453F'),
    'ivory': ('#FFF8EF', '#F2E2D2', '#201710', '#49382C'),
    'lilac': ('#F8F6FF', '#E3DDF0', '#161322', '#3A334A'),
}
BASE = {'light': '#FBFBFC', 'dark': '#191B21'}


def rgb(value):
    return np.array(list(bytes.fromhex(value[1:])), dtype=np.float32)


def luminance(pixels):
    x = pixels / 255.0
    x = np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
    return x[..., 0] * .2126 + x[..., 1] * .7152 + x[..., 2] * .0722


def contrast(y, color):
    fg = luminance(rgb(color))
    return (np.maximum(y, fg) + .05) / (np.minimum(y, fg) + .05)


def blend(pixels, color, percent):
    return pixels + (rgb(color) - pixels) * (percent / 100.0)


def family(pixels):
    mean = pixels.reshape(-1, 3).mean(axis=0)
    if np.ptp(mean) < 7:
        return 'neutral'
    hue = colorsys.rgb_to_hsv(*(mean / 255))[0] * 360
    if 65 <= hue < 172:
        return 'mint'
    if 172 <= hue < 249:
        return 'sky'
    if 249 <= hue < 347:
        return 'lilac'
    return 'ivory'


def current_size():
    # Window dimensions only. Never read the desktop or the contents of a chat.
    try:
        import ctypes
        import win32gui
        import win32process
        import psutil
        ctypes.windll.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
        sizes = []

        def visit(hwnd, unused):
            if win32gui.IsWindowVisible(hwnd) and not win32gui.IsIconic(hwnd):
                _, _, w, h = win32gui.GetClientRect(hwnd)
                if w >= 480 and h >= 320:
                    try:
                        if psutil.Process(win32process.GetWindowThreadProcessId(hwnd)[1]).name().lower() == 'orca.exe':
                            sizes.append((w, h))
                    except psutil.Error:
                        pass
            return True
        win32gui.EnumWindows(visit, None)
        return max(sizes, key=lambda p: p[0] * p[1])
    except (ImportError, OSError, ValueError, AttributeError):
        return (1920, 1032)


def fit_image(image, window, settings, base, width=260):
    w, h = window
    size = width, max(50, min(2 * width, round(h / w * width)))
    align = {'left': (0, .5), 'right': (1, .5), 'top': (.5, 0), 'bottom': (.5, 1)}.get(
        settings['position'], (.5, .5))
    if settings['fit'] == 'contain':
        thumb = ImageOps.contain(image, size)
        result = Image.new('RGB', size, base)
        result.paste(thumb, tuple(round((u - v) * c) for u, v, c in zip(size, thumb.size, align)))
        return result
    if settings['fit'] == 'tile':
        # The installed stylesheet uses the image at its natural dimensions.
        x, y = [round((u - v) * c) for u, v, c in zip(window, image.size, align)]
        xs = (np.arange(size[0]) * w // size[0] - x) % image.width
        ys = (np.arange(size[1]) * h // size[1] - y) % image.height
        return Image.fromarray(np.asarray(image)[ys[:, None], xs])
    return ImageOps.fit(image, size, centering=align)


def decode(data):
    with Image.open(io.BytesIO(data), formats=['JPEG']) as image:
        if image.width * image.height > 50_000_000:
            raise ValueError('size')
        return image.convert('RGB')


def live_frames():
    try:
        port = json.loads(Path('live-status.json').read_text(encoding='utf-8'))['port']
    except (OSError, ValueError, KeyError, TypeError):
        return
    # Only contact a loopback port supported by the companion renderer.
    if type(port) is not int or port not in (39281, 38281, 37281, 36281):
        return
    route = Path('stream-id').read_text(encoding='ascii').strip()
    if not re.fullmatch('[0-9a-f]{48}', route):
        return
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=1.15)
    try:
        conn.request('GET', '/' + route)
        resp = conn.getresponse()
        if resp.status != 200:
            return
        start = time.monotonic()
        count = 0
        # Reuse a single connection. Skip frames between samples to avoid decoding every frame.
        while count < 3 and time.monotonic() - start < 1.6:
            boundary = resp.readline(64)
            if boundary == b'\r\n':
                boundary = resp.readline(64)
            if boundary.strip() != b'--orcaFrame':
                return
            if resp.readline(64).strip().lower() != b'content-type: image/jpeg':
                return
            length = re.fullmatch(rb'content-length: (\d{1,8})', resp.readline(64).strip().lower())
            if not length or not 0 < int(length[1]) <= 16_000_000 or resp.readline(4) != b'\r\n':
                return
            data = resp.read(int(length[1]))
            if time.monotonic() - start >= count * .19:
                count += 1
                yield decode(data)
    finally:
        conn.close()


def frames(slot, live, window, settings, base, preview=False):
    width = 1280 if preview else 260
    images = []
    if live:
        try:
            for image in live_frames():
                images.append(fit_image(image, window, settings, base, width))
                if preview:
                    break
        except (OSError, ValueError, http.client.HTTPException):
            pass
    if images:
        return images, True
    # The numbered still is pinned to state.json. live-frame.jpg can already be the next scene.
    if slot not in (0, 1):
        raise ValueError('slot')
    with Path('theme', f'wallpaper-{slot}.jpg').open('rb') as stream:
        data = stream.read(16_000_001)
    if len(data) > 16_000_000:
        raise ValueError('size')
    return [fit_image(decode(data), window, settings, base, width)], False


def coverage(y, color):
    return float((contrast(y, color) >= 4.5).mean())


def best_ink(pixels, choices, prefer):
    # Prioritize the least legible areas when overall coverage is similar.
    y = luminance(pixels)

    def score(color):
        ratios = contrast(y, color)
        return (ratios >= 4.5).mean() + .08 * min(4.5, np.percentile(ratios, 10)) + .02 * (color == prefer)
    return max(choices, key=score)


def analyze(images, settings, scheme, tokens):
    base = tokens.get('--background', BASE[scheme])
    stack = np.stack(images).astype(np.float32) * (1.0 - settings['scrim'])
    _, h, w, _ = stack.shape

    def zone(x1, x2, y1=.08, y2=.95):
        return stack[:, round(y1*h):round(y2*h), round(x1*w):round(x2*w), :]

    chat = zone(.32, .72, .08, .85)
    sidebar = zone(.02, .27, .035, .97)
    field = zone(.33, .71, .86, .96)
    light, light_sub, dark, dark_sub = PAIRS[family(chat)]
    primary, secondary, opposite, opposite_sub = ((light, light_sub, dark, dark_sub)
        if scheme == 'dark' else (dark, dark_sub, light, light_sub))

    def readable(area, fg, opacity):
        # Check each frame separately so a single bright flash is not lost in the mean.
        ratios = contrast(luminance(blend(area, base, opacity)), fg)
        return bool(((ratios >= 4.5).mean(axis=(1, 2)) >= .99).all())

    # Independent inks need no extra veil if each region already has a legible choice.
    if all(any(readable(area, color, 0) for color in (primary, opposite)) for area in (chat, sidebar)):
        if readable(chat, opposite, 0):
            primary, secondary = opposite, opposite_sub
        opacity = 0
    else:
        # Find the least opaque module fill satisfying the target on the active theme.
        lo, hi = -1, 100
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if readable(chat, primary, mid) and readable(sidebar, primary, mid):
                hi = mid
            else:
                lo = mid
        opacity = hi

    old_color = tokens.get('--chart-1', tokens.get('--foreground', settings['textColor']))
    before = coverage(luminance(blend(chat, base, settings['surface'])), old_color)
    after = coverage(luminance(blend(chat, base, opacity)), primary)
    tint = settings['glassTint']
    previous_left = (blend(sidebar, base, settings['surface']) if settings.get('leftFollowSurface') else
                     blend(blend(sidebar, tint, settings['sidebarPanelAlpha']), tint, settings['sidebarAlpha']))
    left = blend(sidebar, base, opacity)
    # Orca 1.4.328 composites the right panel over two nested module surfaces.
    # A dark ink that works on the raw clouds can disappear on the resulting dark panel.
    right = blend(zone(.77, .98), tint, settings['rightSidebarAlpha'])
    right = blend(blend(right, base, opacity), base, opacity)
    composer = blend(blend(field, base, opacity), tint, settings['card'])
    patch = dict(textColor=primary, secondaryTextColor=secondary, surface=opacity, leftFollowSurface=True,
                 autoTextContrast=False, followTextTheme=False)
    for key, area in [('leftText', left), ('rightText', right), ('inputText', composer)]:
        color = best_ink(area, [light, dark], primary)
        patch[key + 'FollowPrimary'] = color == primary
        if color != primary:
            patch[key + 'Color'] = color
    left_before = coverage(luminance(previous_left), tokens.get('--chart-3', old_color))
    left_after = coverage(luminance(left), patch.get('leftTextColor', primary))
    return dict(patch=patch, before=round(100*before), after=round(100*after),
                leftBefore=round(100*left_before), leftAfter=round(100*left_after))


def preview_dialog(image, settings, scheme, tokens, patch):
    """Compare the same left and center crops without writing any screenshot files."""
    from PySide6.QtCore import Qt, QRectF
    from PySide6.QtGui import QImage, QPainter, QPainterPath, QColor, QFont
    from PySide6.QtWidgets import QDialog, QHBoxLayout, QVBoxLayout, QLabel, QPushButton, QWidget

    buf = image.tobytes()
    frame = QImage(buf, image.width, image.height, image.width * 3, QImage.Format_RGB888).copy()
    bg = tokens['--background']
    dark = scheme == 'dark'
    ink = '#F4F4F7' if dark else '#191B21'
    dim = '#B9BDCA' if dark else '#555968'

    class Sample(QWidget):
        def __init__(self, colors):
            super().__init__()
            self.colors = colors
            self.setMinimumSize(328, 222)

        def paintEvent(self, event):
            p = QPainter(self)
            p.setRenderHint(QPainter.Antialiasing)
            p.setRenderHint(QPainter.SmoothPixmapTransform)
            rect = QRectF(self.rect())
            clip = QPainterPath()
            clip.addRoundedRect(rect, 12, 12)
            p.setClipPath(clip)
            scale = max(self.width() / frame.width(), self.height() / frame.height())
            w, h = self.width() / scale, self.height() / scale
            split = round(self.width()*.27)
            left = QRectF(0, 0, split, self.height())
            chat = QRectF(split, 0, self.width()-split, self.height())
            y = (frame.height()-h)/2
            p.drawImage(left, frame, QRectF(0, y, split/scale, h))
            p.drawImage(chat, frame, QRectF((frame.width()-chat.width()/scale)/2, y, chat.width()/scale, h))

            def veil(region, color, alpha):
                fill = QColor(color)
                fill.setAlphaF(alpha)
                p.fillRect(region, fill)

            veil(rect, '#000000', settings['scrim'])
            veil(chat, bg, self.colors['surface']/100)
            if self.colors.get('leftFollowSurface'):
                veil(left, bg, self.colors['surface']/100)
            else:
                for key in ('sidebarPanelAlpha', 'sidebarAlpha'):
                    veil(left, settings['glassTint'], settings[key]/100)
            text = self.colors['textColor']
            secondary = self.colors['secondaryTextColor']
            side_ink = text if self.colors.get('leftTextFollowPrimary', True) else self.colors['leftTextColor']
            veil(QRectF(split, 0, 1, self.height()), side_ink, .22)

            def line(y, content, color, size, bold=False, x=split+15):
                font = QFont('Microsoft YaHei UI')
                font.setPixelSize(size)
                font.setBold(bold)
                p.setFont(font)
                if settings['textShadow']:
                    shadow = QColor(settings['shadowColor'])
                    shadow.setAlphaF(settings['shadowStrength']/160)
                    p.setPen(shadow)
                    p.drawText(x, y+1, content)
                p.setPen(QColor(color))
                p.drawText(x, y, content)

            line(37, '对话', side_ink, 15, True, 12)
            if not self.colors.get('leftFollowSurface'):
                veil(QRectF(0, 57, split, 30), bg, 1)
            line(77, '⌄ 我的项目', side_ink, 13, True, 8)
            for i, label in enumerate(['壁纸设置', '今日计划', '阅读笔记']):
                line(110 + 35*i, label, side_ink, 14, False, 18)
            line(37, 'Orca', text, 16, True)
            line(63, '刚刚  ·  示例消息', secondary, 13)
            line(105, '傍晚去河边走走吧。', text, 16)
            line(135, '桥上的灯一盏盏亮了。', text, 16)
            line(self.height()-26, '辅助文字  ·  18:30', secondary, 14)
            p.end()

    dialog = QDialog(None, Qt.Dialog | Qt.WindowStaysOnTopHint)
    dialog.setWindowTitle('Orca · 配色对比')
    dialog.setStyleSheet(f'QDialog {{background:{bg};}} QLabel {{color:{ink}; font:14px "Microsoft YaHei UI";}}'
                         f' QPushButton {{color:{bg}; background:{ink}; border-radius:8px; padding:8px 18px;'
                         ' font:14px "Microsoft YaHei UI"; }')
    outer = QVBoxLayout(dialog)
    outer.setContentsMargins(22, 19, 22, 18)
    outer.setSpacing(18)
    row = QHBoxLayout()
    row.setSpacing(16)
    outer.addLayout(row)
    current = dict(surface=settings['surface'], leftFollowSurface=settings.get('leftFollowSurface', False),
                   leftTextFollowPrimary=False, leftTextColor=tokens.get('--chart-3', tokens['--foreground']),
                   textColor=tokens.get('--chart-1', tokens['--foreground']),
                   secondaryTextColor=tokens.get('--chart-2', tokens['--foreground']))
    for title, colors in [('当前配色', current), ('推荐配色', patch)]:
        col = QVBoxLayout()
        col.setSpacing(10)
        link = '聊天区与左栏' if colors.get('leftFollowSurface') else '聊天区'
        heading = QLabel(title + '   ·   ' + link + '底色 ' + str(colors['surface']) + '%')
        heading.setStyleSheet('font-size:16px; font-weight:600')
        col.addWidget(heading)
        col.addWidget(Sample(colors), 1)
        col.addWidget(QLabel('正文  ' + colors['textColor'] + '       辅助  ' + colors['secondaryTextColor']))
        row.addLayout(col, 1)
    foot = QHBoxLayout()
    note = QLabel('同一帧壁纸的左栏与聊天区模拟，未更改设置。')
    note.setStyleSheet(f'color:{dim}')
    foot.addWidget(note)
    foot.addStretch()
    close = QPushButton('返回壁纸设置')
    close.clicked.connect(dialog.accept)
    foot.addWidget(close)
    outer.addLayout(foot)
    dialog.resize(min(916, dialog.screen().availableGeometry().width() - 40), 426)
    return dialog


def main():
    request = json.load(sys.stdin)
    scheme = request['scheme']
    if scheme not in BASE:
        raise ValueError('scheme')
    tokens = json.loads(Path('theme', scheme + '.json').read_text(encoding='utf-8'))['tokens']
    settings = request['settings']
    patch = request.get('preview')
    images, live = frames(request['slot'], request['live'], current_size(), settings, tokens['--background'], bool(patch))
    if patch:
        from PySide6.QtWidgets import QApplication
        app = QApplication([])
        dialog = preview_dialog(images[0], settings, scheme, tokens, patch)
        dialog.exec()
        print('null')
        return
    result = analyze(images, settings, scheme, tokens)
    print(json.dumps(dict(result, samples=len(images), live=live)))


if __name__ == '__main__':
    main()
