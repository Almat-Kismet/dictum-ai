from PyQt6.QtCore import QSize, Qt, pyqtSignal
from PyQt6.QtGui import QColor, QIcon, QMouseEvent, QPainter, QPen, QPixmap
from PyQt6.QtWidgets import QHBoxLayout, QLabel, QToolButton, QWidget

from dictum_agent.ui.styles import APP_NAME, CONTROL_COLOR
from dictum_agent.ui.window_gestures import WindowGestures


def control_icon(*, close: bool) -> QIcon:
    # Draw at 2x density for crisp controls on Retina and scaled Windows screens.
    pixmap = QPixmap(32, 32)
    pixmap.setDevicePixelRatio(2)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(QPen(QColor(CONTROL_COLOR), 1.4, cap=Qt.PenCapStyle.RoundCap))
    if close:
        painter.drawLine(4, 4, 12, 12)
        painter.drawLine(4, 12, 12, 4)
    else:
        painter.drawLine(4, 8, 12, 8)
    painter.end()
    return QIcon(pixmap)


class TitleBar(QWidget):
    minimize_requested = pyqtSignal()
    close_requested = pyqtSignal()

    def __init__(self, gestures: WindowGestures, parent: QWidget) -> None:
        super().__init__(parent)
        self._gestures = gestures
        self.setObjectName("titleBar")
        self.setFixedHeight(42)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(14, 4, 8, 4)
        layout.setSpacing(4)
        caption = QLabel(APP_NAME, self)
        caption.setObjectName("titleCaption")
        caption.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        layout.addWidget(caption)
        layout.addStretch()
        self.minimize_button = QToolButton(self)
        self.minimize_button.setIcon(control_icon(close=False))
        self.minimize_button.setToolTip("Свернуть")
        self.minimize_button.setAccessibleName("Свернуть")
        self.minimize_button.clicked.connect(self.minimize_requested.emit)
        self.close_button = QToolButton(self)
        self.close_button.setObjectName("closeButton")
        self.close_button.setIcon(control_icon(close=True))
        self.close_button.setToolTip("Закрыть")
        self.close_button.setAccessibleName("Закрыть")
        self.close_button.clicked.connect(self.close_requested.emit)
        for button in (self.minimize_button, self.close_button):
            button.setFixedSize(30, 30)
            button.setIconSize(QSize(16, 16))
            button.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
            layout.addWidget(button)

    def mousePressEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self._gestures.begin(event.globalPosition().toPoint())
            event.accept()
        else:
            super().mousePressEvent(event)

    def mouseMoveEvent(self, event: QMouseEvent) -> None:
        if event.buttons() & Qt.MouseButton.LeftButton:
            self._gestures.update(event.globalPosition().toPoint())
            event.accept()
        else:
            super().mouseMoveEvent(event)

    def mouseReleaseEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self._gestures.end()
        super().mouseReleaseEvent(event)
