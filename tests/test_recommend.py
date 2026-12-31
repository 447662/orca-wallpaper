import importlib.util
import json
import os
import secrets
from io import BytesIO
from pathlib import Path
import unittest
from unittest.mock import patch

from PIL import Image

spec = importlib.util.spec_from_file_location(
    'recommend', Path(__file__).resolve().parent.parent / 'settings-panel' / 'recommend.py')
rec = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rec)

settings = dict(textColor='#111111', surface=0, scrim=0, glassTint='#67DCE7', sidebarPanelAlpha=0,
                sidebarAlpha=0, rightSidebarAlpha=0, card=0, fit='cover', position='center')


def image(color):
    return Image.new('RGB', (256, 140), color)


class RecommendTests(unittest.TestCase):
    def test_live_sampling_uses_only_companion_ports(self):
        data = BytesIO()
        image('white').save(data, 'JPEG')
        jpeg = data.getvalue()
        headers = b'--orcaFrame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n' % len(jpeg)
        for port in (39281, 38281, 37281, 36281):
            route = secrets.token_hex(24)
            with self.subTest(port=port), patch.object(rec.http.client, 'HTTPConnection') as connect, \
                    patch.object(Path, 'read_text', side_effect=[json.dumps({'port': port}), route]):
                response = BytesIO(headers + jpeg + b'\r\n')
                response.status = 200
                connect.return_value.getresponse.return_value = response
                self.assertEqual([frame.size for frame in rec.live_frames()], [(256, 140)])
                connect.assert_called_once_with('127.0.0.1', port, timeout=1.15)
                connect.return_value.request.assert_called_once_with('GET', '/' + route)
                connect.return_value.close.assert_called_once()
        for status in ('{}', 'invalid', '{"port":80}', '{"port":"39281"}'):
            with self.subTest(status=status), patch.object(rec.http.client, 'HTTPConnection') as connect, \
                    patch.object(Path, 'read_text', return_value=status) as read:
                self.assertEqual(list(rec.live_frames()), [])
                read.assert_called_once()
                connect.assert_not_called()

    def test_comparison_uses_same_frame_and_two_module_fills(self):
        os.environ['QT_QPA_PLATFORM'] = 'offscreen'
        from PySide6.QtWidgets import QApplication, QPushButton, QWidget
        app = QApplication.instance() or QApplication([])
        for scheme in ('light', 'dark'):
            tokens = {'--background':rec.BASE[scheme], '--foreground':'#0F0F0F'}
            frame = image('#808080')
            proposed = {'textColor':'#F8F6FF', 'secondaryTextColor':'#E3DDF0', 'surface':62, 'leftFollowSurface':True}
            window = rec.preview_dialog(frame, dict(settings, textShadow=True, shadowStrength=60,
                shadowColor='#000000'), scheme, tokens, proposed)
            window.show()
            app.processEvents()
            panels = [widget for widget in window.findChildren(QWidget) if type(widget).__name__ == 'Sample']
            self.assertEqual(len(panels), 2)
            a, b = [panel.grab().toImage().pixelColor(30, 15).red() for panel in panels]
            self.assertEqual(a, 128)
            self.assertLess(abs(b - (128*.38 + rec.rgb(rec.BASE[scheme])[0]*.62)), 2)
            self.assertEqual(b, panels[1].grab().toImage().pixelColor(184, 15).red())
            self.assertEqual(b, panels[1].grab().toImage().pixelColor(4, 68).red())
            self.assertEqual(panels[0].grab().toImage().pixelColor(4, 68).red(), rec.rgb(rec.BASE[scheme])[0])
            window.findChild(QPushButton).click()
            self.assertFalse(window.isVisible())

    def test_uniform_bright_and_dark_keep_wallpaper_visible(self):
        for scheme in ['dark', 'light']:
            for bg, expected in [('white', '#12151A'), ('black', '#F7F8FA')]:
                res = rec.analyze([image(bg)], settings, scheme, {})
                self.assertEqual(res['patch']['surface'], 0)
                self.assertEqual(res['patch']['textColor'], expected)
                self.assertEqual(res['after'], 100)

    def test_on_mixed_and_changing_frames_use_the_active_theme(self):
        for scheme, fg in [('dark', '#F7F8FA'), ('light', '#12151A')]:
            res = rec.analyze([image('white'), image('black'), image('black')], settings, scheme, {})
            self.assertEqual(res['patch']['textColor'], fg)
            self.assertTrue(0 < res['patch']['surface'] < 70)
            self.assertEqual(res['after'], 100)
            self.assertLess(res['before'], 50)

    def test_sidebar_alone_can_require_a_shared_fill(self):
        backdrop = image('black')
        backdrop.paste('white', (0, 0, 36, 140))
        result = rec.analyze([backdrop], settings, 'dark', {'--chart-3':'#F8F6FF'})
        self.assertTrue(result['patch']['leftFollowSurface'])
        self.assertGreaterEqual(result['patch']['surface'], 60)
        self.assertLess(result['leftBefore'], 70)
        self.assertEqual(result['leftAfter'], 100)
        linked = dict(settings, **result['patch'], sidebarPanelAlpha=98, sidebarAlpha=97)
        self.assertEqual(rec.analyze([backdrop], linked, 'dark', {'--chart-3':'#F8F6FF'})['leftBefore'], 100)

    def test_tones_and_independent_sidebars(self):
        cool = image('#182955')
        warm = image('#552811')
        self.assertNotEqual(rec.analyze([cool], settings, 'dark', {})['patch']['textColor'],
                            rec.analyze([warm], settings, 'dark', {})['patch']['textColor'])
        cool.paste('white', (192, 0, 256, 140))
        out = rec.analyze([cool], settings, 'dark', {})['patch']
        self.assertTrue(out['leftTextFollowPrimary'])
        self.assertFalse(out['rightTextFollowPrimary'])
        self.assertFalse(out['autoTextContrast'])
        self.assertNotIn('inputTextColor', out)

    def test_right_panel_layers_over_a_bright_wallpaper(self):
        backdrop = image('white')
        backdrop.paste('black', (84, 0, 130, 140))
        dark = rec.analyze([backdrop], settings, 'dark', {})['patch']
        self.assertGreater(dark['surface'], 50)
        self.assertTrue(dark['rightTextFollowPrimary'])
        self.assertNotIn('rightTextColor', dark)
        inverse = image('black')
        inverse.paste('white', (84, 0, 130, 140))
        light = rec.analyze([inverse], settings, 'light', {})['patch']
        self.assertGreater(light['surface'], 30)
        self.assertTrue(light['rightTextFollowPrimary'])

    def test_crop_position_and_fit(self):
        panorama = image('black')
        panorama.paste('white', (128, 0, 256, 140))
        def fitted(fit, pos):
            return rec.fit_image(panorama, (600, 900), dict(settings, fit=fit, position=pos), '#808080')
        self.assertEqual(fitted('cover', 'left').getpixel((120, 100)), (0, 0, 0))
        self.assertEqual(fitted('cover', 'right').getpixel((120, 100)), (255, 255, 255))
        self.assertEqual(fitted('contain', 'center').getpixel((10, 0)), (128, 128, 128))
        self.assertEqual(fitted('tile', 'center').size, (260, 390))

    def test_current_slot_fallback_and_no_substitution_on_decode_error(self):
        data = BytesIO()
        image('white').save(data, 'JPEG')
        with patch.object(rec, 'live_frames', side_effect=OSError()), \
                patch.object(Path, 'open', return_value=BytesIO(data.getvalue())):
            images, live = rec.frames(1, True, (1920, 1080), settings, '#191B21')
            self.assertEqual(len(images), 1)
            self.assertFalse(live)
        with patch.object(Path, 'open', return_value=BytesIO(b'invalid')):
            with self.assertRaises(OSError):
                rec.frames(0, False, (1920, 1080), settings, '#191B21')
        with self.assertRaises(ValueError):
            rec.frames(2, False, (1920, 1080), settings, '#191B21')


if __name__ == '__main__':
    unittest.main()
