"""Native window gestures with a local, bounded fallback for unsupported platforms."""

import logging

from PyQt6.QtCore import QPoint, QRect, Qt
from PyQt6.QtGui import QColor, QMouseEvent, QPainter, QPaintEvent, QPen
from PyQt6.QtWidgets import QWidget

from dictum_agent.ui.styles import RESIZE_GRIP_COLOR

logger = logging.getLogger(__name__)


class WindowGestures:
    def __init__(self, window: QWidget) -> None:
        self._window = window
        self._origin: QPoint | None = None
        self._initial_rect = QRect()
        self._edges = Qt.Edge(0)

    def _try_system_operation(self, edges: Qt.Edge | None) -> bool:
        handle = self._window.windowHandle()
        method_name = "startSystemMove" if edges is None else "startSystemResize"
        operation = getattr(handle, method_name, None)
        if not callable(operation):
            logger.info("%s unavailable; using manual window gesture", method_name)
            return False
        try:
            started = operation() if edges is None else operation(edges)
        except RuntimeError:
            logger.exception("%s failed; using manual window gesture", method_name)
            return False
        if not started:
            logger.info("%s unsupported by this platform; using manual window gesture", method_name)
        return bool(started)

    def begin(self, global_pos: QPoint, edges: Qt.Edge | None = None) -> None:
        self.end()
        if self._try_system_operation(edges):
            return
        self._origin = QPoint(global_pos)
        self._initial_rect = self._window.geometry()
        self._edges = Qt.Edge(0) if edges is None else edges

    def update(self, global_pos: QPoint) -> None:
        if self._origin is None:
            return
        delta = global_pos - self._origin
        if not self._edges:
            self._window.move(self._initial_rect.topLeft() + delta)
            return
        rect = QRect(self._initial_rect)
        minimum = self._window.minimumSize()
        if self._edges & Qt.Edge.LeftEdge:
            rect.setLeft(min(rect.left() + delta.x(), rect.right() - minimum.width() + 1))
        if self._edges & Qt.Edge.RightEdge:
            rect.setRight(max(rect.right() + delta.x(), rect.left() + minimum.width() - 1))
        if self._edges & Qt.Edge.TopEdge:
            rect.setTop(min(rect.top() + delta.y(), rect.bottom() - minimum.height() + 1))
        if self._edges & Qt.Edge.BottomEdge:
            rect.setBottom(max(rect.bottom() + delta.y(), rect.top() + minimum.height() - 1))
        self._window.setGeometry(rect)

    def end(self) -> None:
        self._origin = None


class ResizeHandle(QWidget):
    """Only border widgets intercept resize presses; content keeps normal mouse events."""

    def __init__(
        self,
        gestures: WindowGestures,
        edges: Qt.Edge,
        parent: QWidget,
        *,
        visible_grip: bool = False,
    ) -> None:
        super().__init__(parent)
        self._gestures = gestures
        self._edges = edges
        self._visible_grip = visible_grip
        horizontal = bool(edges & (Qt.Edge.LeftEdge | Qt.Edge.RightEdge))
        vertical = bool(edges & (Qt.Edge.TopEdge | Qt.Edge.BottomEdge))
        if horizontal and vertical:
            diagonal = edges in (
                Qt.Edge.TopEdge | Qt.Edge.LeftEdge,
                Qt.Edge.BottomEdge | Qt.Edge.RightEdge,
            )
            cursor = Qt.CursorShape.SizeFDiagCursor if diagonal else Qt.CursorShape.SizeBDiagCursor
        else:
            cursor = Qt.CursorShape.SizeHorCursor if horizontal else Qt.CursorShape.SizeVerCursor
        self.setCursor(cursor)
        if visible_grip:
            self.setFixedSize(20, 16)
            self.setToolTip("Потяните, чтобы изменить размер")
            self.setAccessibleName("Изменить размер окна")

    def mousePressEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self._gestures.begin(event.globalPosition().toPoint(), self._edges)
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

    def paintEvent(self, event: QPaintEvent) -> None:
        painter = QPainter(self)
        if self._visible_grip:
            painter.setRenderHint(QPainter.RenderHint.Antialiasing)
            painter.setPen(QPen(QColor(RESIZE_GRIP_COLOR), 1.5, cap=Qt.PenCapStyle.RoundCap))
            for offset in (0, 4, 8):
                painter.drawLine(6 + offset, 12, 16, 2 + offset)
        else:
            # Fully transparent pixels of a layered Windows window can be click-through.
            # A visually transparent alpha of 1 keeps the resize border hit-testable.
            painter.fillRect(self.rect(), QColor(0, 0, 0, 1))
