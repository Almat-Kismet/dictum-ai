import unittest
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory

from PyQt6.QtCore import QSettings, QTimer
from PyQt6.QtWidgets import QApplication, QStyle, QSystemTrayIcon
from test_desktop_auth import MemoryCredentials

from dictum_agent.app import _show_system_tray
from dictum_agent.auth import AuthService
from dictum_agent.ui.floating_window import GEOMETRY_KEY, FloatingWindow


class SystemTrayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])

    def setUp(self) -> None:
        self.addCleanup(self.app.setWindowIcon, self.app.windowIcon())
        self.app.setWindowIcon(self.app.style().standardIcon(QStyle.StandardPixmap.SP_ComputerIcon))

    def open_window(self, *, tray_available: bool) -> FloatingWindow:
        self.addCleanup(self.app.setQuitOnLastWindowClosed, self.app.quitOnLastWindowClosed())
        self.app.setQuitOnLastWindowClosed(not tray_available)
        folder = self.enterContext(TemporaryDirectory())
        self.settings = QSettings(str(Path(folder) / "agent.ini"), QSettings.Format.IniFormat)
        window = FloatingWindow(
            self.settings,
            AuthService(credentials=MemoryCredentials()),
            hide_on_close=tray_available,
        )
        self.addCleanup(window.shutdown)
        self.addCleanup(window.close)
        if tray_available:
            _show_system_tray(self.app, window)
        window.show()
        return window

    def run_until_quit(self, action: Callable[[], None]) -> None:
        timeout = QTimer()
        timeout.setSingleShot(True)
        timeout.timeout.connect(lambda: self.app.exit(1))
        timeout.start(1000)
        QTimer.singleShot(0, action)
        self.assertEqual(self.app.exec(), 0)

    def test_tray_restores_hidden_window_and_preserves_background_progress(self):
        window = self.open_window(tray_available=True)
        tray = window.findChild(QSystemTrayIcon)
        self.assertTrue(tray.isVisible())
        window.title_bar.close_button.click()
        self.assertFalse(window.isVisible())
        self.assertTrue(window.intro._timer.isActive())

        window._auth_controller.authenticated.emit(True)
        tray.activated.emit(QSystemTrayIcon.ActivationReason.Context)
        self.assertFalse(window.isVisible())
        tray.activated.emit(QSystemTrayIcon.ActivationReason.Trigger)
        self.assertTrue(window.isVisible())
        self.assertIs(window.stack.currentWidget(), window.history)

        window.title_bar.minimize_button.click()
        self.assertTrue(window.isMinimized())
        tray.contextMenu().actions()[0].trigger()
        self.assertFalse(window.isMinimized())
        self.assertIs(window.stack.currentWidget(), window.history)

    def test_tray_quits_from_visible_and_hidden_windows(self):
        for visible in (True, False):
            with self.subTest(visible=visible):
                window = self.open_window(tray_available=True)
                tray = window.findChild(QSystemTrayIcon)
                if not visible:
                    window.title_bar.close_button.click()
                self.run_until_quit(tray.contextMenu().actions()[1].trigger)
                self.assertFalse(tray.isVisible())
                self.assertFalse(window.intro._timer.isActive())
                self.assertEqual(self.settings.value(GEOMETRY_KEY), window.geometry())

    def test_close_quits_without_a_tray(self):
        window = self.open_window(tray_available=False)
        self.run_until_quit(window.title_bar.close_button.click)
        self.assertFalse(window.intro._timer.isActive())
        self.assertEqual(self.settings.value(GEOMETRY_KEY), window.geometry())
