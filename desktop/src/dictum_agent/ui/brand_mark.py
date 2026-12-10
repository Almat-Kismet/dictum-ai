"""Small resolution-independent D monogram drawn with Qt, without image assets."""

from PyQt6.QtCore import QEasingCurve, QRectF, Qt, QVariantAnimation
from PyQt6.QtGui import QColor, QPainter, QPainterPath, QPaintEvent, QPen
from PyQt6.QtWidgets import QWidget

from dictum_agent.ui.styles import ACCENT


class BrandMark(QWidget):
    def __init__(self, size: int = 76, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setFixedSize(size, size)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self._pulse = 0.0
        self._animation = QVariantAnimation(self)
        self._animation.setDuration(1800)
        self._animation.setStartValue(0.0)
        self._animation.setKeyValueAt(0.5, 1.0)
        self._animation.setEndValue(0.0)
        self._animation.setEasingCurve(QEasingCurve.Type.InOutSine)
        self._animation.setLoopCount(-1)
        self._animation.valueChanged.connect(self._set_pulse)

    def start(self) -> None:
        self._animation.start()

    def stop(self) -> None:
        self._animation.stop()
        self._set_pulse(0.0)

    def _set_pulse(self, value: float) -> None:
        self._pulse = value
        self.update()

    def paintEvent(self, event: QPaintEvent) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.scale(self.width() / 76, self.height() / 76)
        painter.translate(38, 38)
        scale = 1.0 + self._pulse * 0.035
        painter.scale(scale, scale)
        painter.translate(-38, -38)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor("#E8F2ED"))
        painter.drawRoundedRect(QRectF(3, 3, 70, 70), 22, 22)
        painter.setPen(QPen(QColor(ACCENT), 5, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
        path = QPainterPath()
        path.moveTo(27, 23)
        path.lineTo(27, 53)
        path.lineTo(37, 53)
        path.cubicTo(58, 53, 58, 23, 37, 23)
        path.lineTo(34, 23)
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawPath(path)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor(ACCENT))
        painter.drawEllipse(QRectF(32, 20.5, 5, 5))
