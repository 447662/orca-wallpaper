"""Check the composited background of ordinary and sticky rows in Chromium."""
import os
from pathlib import Path
import subprocess
import sys
import unittest


def render():
    from PySide6.QtCore import QTimer
    from PySide6.QtWidgets import QApplication
    from PySide6.QtWebEngineWidgets import QWebEngineView

    app = QApplication([])
    view = QWebEngineView()
    view.resize(760, 460)
    css = (Path(__file__).resolve().parents[1] / 'sidebar-wallpaper.css').read_text(encoding='utf8')
    css = '\n'.join(line for line in css.splitlines() if '__STREAM_ID__' not in line)
    opacity = (65 * 101 + 50) / 101**2
    html = f"""<!doctype html><html data-theme-background style="
      --orca-theme-background-image:url('orca-plugin-image://installed/local.wallpaper-engine-sync/dev/theme-1');
      --worktree-sidebar: #191b21;--background:#191b21;--orca-theme-background-opacity:{opacity}">
      <head><style>*{{margin:0}}body{{background-color:rgb(180,120,120)}}
      .bg-worktree-sidebar{{background-color:var(--worktree-sidebar)}}
      [data-app-left-column]{{display:flex}}
      [data-sidebar-content-shell]{{width:550px;height:460px}}
      [data-thread-list-row], [data-worktree-sticky-header]{{height:50px;margin:20px 0}}
      .sticky{{position:sticky;top:0;z-index:20}}
      </style><style>{css}</style></head>
      <body><div data-app-left-column><div data-sidebar-content-shell class="bg-worktree-sidebar">
      <div data-unified-thread-list>
        <div data-thread-list-row class="sticky bg-worktree-sidebar"></div>
        <div data-thread-list-row class="bg-worktree-sidebar"></div>
      </div>
      <div data-worktree-sidebar>
        <div data-worktree-sticky-header data-worktree-sticky-header-active class="sticky bg-worktree-sidebar"></div>
      </div></div></div></body></html>"""

    def check():
        image = view.grab().toImage()
        colors = [image.pixelColor(240, y).getRgb()[:3] for y in (10, 45, 115, 185, 310)]
        valid = all(abs(actual - expected) <= 2 for pixel in colors
                    for actual, expected in zip(pixel, (103, 74, 77)))
        if not valid:
            print('Expected one 50% surface at every sample, got', colors)
        app.exit(0 if valid else 1)

    view.loadFinished.connect(lambda ok: QTimer.singleShot(400, check))
    view.setHtml(html)
    view.show()
    QTimer.singleShot(6000, lambda: app.exit(2))
    sys.exit(app.exec())


class SidebarRendering(unittest.TestCase):
    def test_single_fill_including_pinned_and_nested_project_rows(self):
        env = dict(os.environ, QT_QPA_PLATFORM='offscreen', QT_SCALE_FACTOR='1',
                   QTWEBENGINE_CHROMIUM_FLAGS='--disable-gpu --disable-background-networking --log-level=3')
        subprocess.run([sys.executable, '-I', '-B', __file__, '--render'], check=True, env=env, timeout=15)


if __name__ == '__main__':
    if '--render' in sys.argv:
        render()
    unittest.main()
