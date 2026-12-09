import logging
import sys

from PyQt6.QtCore import QRect, QSettings, Qt, QTimer
from PyQt6.QtGui import QCloseEvent, QGuiApplication, QMoveEvent, QResizeEvent, QScreen, QShowEvent
from PyQt6.QtWidgets import (
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from dictum_agent.auth import AuthService
from dictum_agent.consultations import Consultation
from dictum_agent.geometry import Rect, restore_placement
from dictum_agent.ui.auth_controller import AuthController
from dictum_agent.ui.auth_screen import AuthScreen
from dictum_agent.ui.consultation_screen import ConsultationScreen
from dictum_agent.ui.history_screen import HistoryScreen
from dictum_agent.ui.intro_screen import IntroScreen
from dictum_agent.ui.styles import APP_NAME, MINIMUM_SIZE, RESIZE_BORDER
from dictum_agent.ui.title_bar import TitleBar
from dictum_agent.ui.window_gestures import ResizeHandle, WindowGestures

logger = logging.getLogger(__name__)
GEOMETRY_KEY = "window/normalRect-v1"


def placement_rect(rect: QRect) -> Rect:
    return Rect(rect.x(), rect.y(), rect.width(), rect.height())


class FloatingWindow(QWidget):
    def __init__(
        self,
        settings: QSettings | None = None,
        auth_service: AuthService | None = None,
        *,
        hide_on_close: bool = False,
    ) -> None:
        super().__init__(
            None,
            Qt.WindowType.Window
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.WindowMinimizeButtonHint
            | Qt.WindowType.WindowCloseButtonHint,
        )
        self._settings = settings if settings is not None else QSettings()
        self._hide_on_close = hide_on_close
        self._ready = False
        self._closing = False
        self._normal_rect = QRect()
        self.setObjectName("floatingWindow")
        self.setWindowTitle(APP_NAME)
        self.setWindowModality(Qt.WindowModality.NonModal)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setMinimumSize(*MINIMUM_SIZE)
        self.gestures = WindowGestures(self)
        self._save_timer = QTimer(self)
        self._save_timer.setSingleShot(True)
        self._save_timer.setInterval(350)
        self._save_timer.timeout.connect(self._save_geometry)

        grid = QGridLayout(self)
        grid.setContentsMargins(0, 0, 0, 0)
        grid.setSpacing(0)
        surface = QFrame(self)
        surface.setObjectName("surface")
        content = QVBoxLayout(surface)
        content.setContentsMargins(1, 1, 1, 1)
        content.setSpacing(0)
        self.title_bar = TitleBar(self.gestures, surface)
        self.title_bar.minimize_requested.connect(self.showMinimized)
        self.title_bar.close_requested.connect(self.close)
        content.addWidget(self.title_bar)

        self.stack = QStackedWidget(surface)
        self.intro = IntroScreen(self.stack)
        self.auth = AuthScreen(self.stack)
        self.history = HistoryScreen(self.stack)
        self.consultation = ConsultationScreen(self._settings, self.stack)
        self.stack.addWidget(self.intro)
        self.stack.addWidget(self.auth)
        self.stack.addWidget(self.history)
        self.stack.addWidget(self.consultation)
        self._auth_controller = AuthController(
            self.auth,
            self.history,
            self.consultation,
            auth_service if auth_service is not None else AuthService(),
            self,
        )
        self._auth_controller.authenticated.connect(self._show_history)
        self._auth_controller.signed_out.connect(self._show_signed_out)
        self.intro.finished.connect(self._show_auth)
        self.history.consultation_opened.connect(self._show_consultation)
        self.consultation.back_requested.connect(self._back_to_history)
        content.addWidget(self.stack, 1)
        footer = QHBoxLayout()
        footer.setContentsMargins(0, 0, 8, 4)
        footer.addStretch()
        footer.addWidget(
            ResizeHandle(
                self.gestures,
                Qt.Edge.BottomEdge | Qt.Edge.RightEdge,
                surface,
                visible_grip=True,
            )
        )
        content.addLayout(footer)
        grid.addWidget(surface, 1, 1)
        grid.setRowStretch(1, 1)
        grid.setColumnStretch(1, 1)
        for row, column, edges in (
            (0, 0, Qt.Edge.TopEdge | Qt.Edge.LeftEdge),
            (0, 1, Qt.Edge.TopEdge),
            (0, 2, Qt.Edge.TopEdge | Qt.Edge.RightEdge),
            (1, 0, Qt.Edge.LeftEdge),
            (1, 2, Qt.Edge.RightEdge),
            (2, 0, Qt.Edge.BottomEdge | Qt.Edge.LeftEdge),
            (2, 1, Qt.Edge.BottomEdge),
            (2, 2, Qt.Edge.BottomEdge | Qt.Edge.RightEdge),
        ):
            handle = ResizeHandle(self.gestures, edges, self)
            if row != 1:
                handle.setFixedHeight(RESIZE_BORDER)
            if column != 1:
                handle.setFixedWidth(RESIZE_BORDER)
            grid.addWidget(handle, row, column)

        saved = self._settings.value(GEOMETRY_KEY)
        if saved is not None and not isinstance(saved, QRect):
            logger.warning("Ignoring invalid saved geometry: expected QRect")
        self._apply_placement(saved if isinstance(saved, QRect) else None)
        self._ready = True
        app = QGuiApplication.instance()
        if app is not None:
            app.screenAdded.connect(self._screen_added)
            app.screenRemoved.connect(self._screen_removed)
            app.aboutToQuit.connect(self.shutdown)
        for screen in QGuiApplication.screens():
            self._watch_screen(screen)
        self._mac_policy = None
        if sys.platform == "darwin" and QGuiApplication.platformName() == "cocoa":
            from dictum_agent.ui.macos_window import MacWindowPolicy

            try:
                self._mac_policy = MacWindowPolicy(self)
            except (OSError, AttributeError):
                logger.exception("Could not initialize macOS floating window policy")
            if self._mac_policy is not None and app is not None:
                app.applicationStateChanged.connect(self._mac_policy.schedule)

    def _watch_screen(self, screen: QScreen) -> None:
        screen.availableGeometryChanged.connect(self._ensure_visible)

    def _screen_added(self, screen: QScreen) -> None:
        self._watch_screen(screen)
        self._ensure_visible()

    def _screen_removed(self, screen: QScreen) -> None:
        self._ensure_visible()

    def _ensure_visible(self, *_: object) -> None:
        if self._closing:
            return
        if self.isMinimized():
            # Do not restore or activate a minimized window after a display change.
            return
        self._apply_placement(self.geometry())

    def _apply_placement(self, saved: QRect | None) -> None:
        primary = QGuiApplication.primaryScreen()
        if primary is None:
            logger.warning("No screen available; using minimum window size")
            self.resize(*MINIMUM_SIZE)
            self._normal_rect = self.geometry()
            return
        placed = restore_placement(
            placement_rect(saved) if saved is not None else None,
            [placement_rect(screen.availableGeometry()) for screen in QGuiApplication.screens()],
            placement_rect(primary.availableGeometry()),
        )
        rect = QRect(placed.x, placed.y, placed.width, placed.height)
        if saved is not None and rect != saved:
            logger.info("Adjusted window geometry to an available screen: %s", rect.getRect())
        self.setGeometry(rect)
        self._normal_rect = rect

    def showEvent(self, event: QShowEvent) -> None:
        super().showEvent(event)
        if not self._closing:
            self._ensure_visible()
            if self._mac_policy is not None:
                self._mac_policy.schedule()
            self.intro.start()  # Idempotent when restoring the window.

    def show_and_activate(self) -> None:
        if self.isMinimized():
            self.showNormal()
        else:
            self.show()
        self.raise_()
        self.activateWindow()

    def _show_auth(self) -> None:
        if self._closing or self.stack.currentWidget() is not self.intro:
            return
        self.intro.stop()
        self.stack.setCurrentWidget(self.auth)
        self._auth_controller.restore()

    def _show_history(self, activate: bool) -> None:
        self.stack.setCurrentWidget(self.history)
        if activate and self.isVisible():
            self.show_and_activate()

    def _show_consultation(self, consultation: Consultation) -> None:
        if self.stack.currentWidget() is self.history:
            self.stack.setCurrentWidget(self.consultation)
            self.consultation.present(consultation)
            self.consultation.back_button.setFocus(Qt.FocusReason.OtherFocusReason)

    def _back_to_history(self) -> None:
        self._auth_controller.leave_consultation()
        self.consultation.clear()
        self.stack.setCurrentWidget(self.history)
        self.history.restore_focus()

    def _show_signed_out(self) -> None:
        self.consultation.clear()
        self.stack.setCurrentWidget(self.auth)

    def _geometry_changed(self) -> None:
        if self._ready and not self._closing and not self.isMinimized() and not self.isMaximized():
            self._normal_rect = self.geometry()
            self._save_timer.start()

    def moveEvent(self, event: QMoveEvent) -> None:
        super().moveEvent(event)
        self._geometry_changed()

    def resizeEvent(self, event: QResizeEvent) -> None:
        super().resizeEvent(event)
        self._geometry_changed()

    def _save_geometry(self) -> None:
        if not self._normal_rect.isValid():
            return
        self._settings.setValue(GEOMETRY_KEY, self._normal_rect)
        self._settings.sync()
        if self._settings.status() != QSettings.Status.NoError:
            logger.warning("Could not save window geometry: %s", self._settings.status().name)

    def shutdown(self) -> None:
        if self._closing:
            return
        self._closing = True
        if self._mac_policy is not None:
            self._mac_policy.stop()
        self.intro.stop()
        self._auth_controller.stop()
        self.consultation.clear()
        self.gestures.end()
        self._save_timer.stop()
        self._save_geometry()
        logger.info("Window closed; animations and timers stopped")

    def closeEvent(self, event: QCloseEvent) -> None:
        if not self._hide_on_close:
            self.shutdown()
        super().closeEvent(event)
