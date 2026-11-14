from PyQt6.QtCore import QEasingCurve, QPropertyAnimation, Qt, QTimer, pyqtSignal
from PyQt6.QtWidgets import QGraphicsOpacityEffect, QLabel, QVBoxLayout, QWidget

from dictum_agent.ui.brand_mark import BrandMark
from dictum_agent.ui.styles import APP_NAME, INTRO_DURATION_MS


class IntroScreen(QWidget):
    finished = pyqtSignal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._started = False
        self._finished = False
        layout = QVBoxLayout(self)
        layout.setContentsMargins(22, 8, 22, 16)
        layout.setSpacing(22)
        layout.addStretch(2)
        self.mark = BrandMark(parent=self)
        layout.addWidget(self.mark, alignment=Qt.AlignmentFlag.AlignHCenter)

        text = QWidget(self)
        text_layout = QVBoxLayout(text)
        text_layout.setContentsMargins(0, 0, 0, 0)
        text_layout.setSpacing(12)
        title = QLabel(APP_NAME, text)
        title.setObjectName("brandTitle")
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title.setWordWrap(True)
        subtitle = QLabel("Ваш лучший ассистент для заполнения МИС", text)
        subtitle.setObjectName("introSubtitle")
        subtitle.setWordWrap(True)
        subtitle.setAlignment(Qt.AlignmentFlag.AlignCenter)
        text_layout.addWidget(title)
        text_layout.addWidget(subtitle)
        layout.addWidget(text)
        layout.addStretch(3)

        self._opacity = QGraphicsOpacityEffect(text)
        text.setGraphicsEffect(self._opacity)
        self._opacity.setOpacity(0.0)
        self._fade = QPropertyAnimation(self._opacity, b"opacity", self)
        self._fade.setDuration(800)
        self._fade.setStartValue(0.0)
        self._fade.setEndValue(1.0)
        self._fade.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.setTimerType(Qt.TimerType.PreciseTimer)
        self._timer.setInterval(INTRO_DURATION_MS)
        self._timer.timeout.connect(self._complete)

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        self.mark.start()
        self._fade.start()
        self._timer.start()

    def stop(self) -> None:
        self._timer.stop()
        self._fade.stop()
        self.mark.stop()

    def _complete(self) -> None:
        if self._finished:
            return
        self._finished = True
        self.stop()
        self.finished.emit()
