from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtGui import QKeySequence, QShortcut
from PyQt6.QtWidgets import (
    QHBoxLayout,
    QLabel,
    QListWidget,
    QListWidgetItem,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from dictum_agent.consultations import Consultation
from dictum_agent.ui.auth_screen import wrapped_label


class HistoryScreen(QWidget):
    consultation_opened = pyqtSignal(Consultation)
    refresh_requested = pyqtSignal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._scroll_position = 0
        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 12, 16, 10)
        layout.setSpacing(12)

        header = QHBoxLayout()
        title = QLabel("История консультаций", self)
        title.setObjectName("historyTitle")
        title.setWordWrap(True)
        header.addWidget(title, 1)
        self.logout_button = QPushButton("Выйти", self)
        self.logout_button.setObjectName("secondary")
        self.logout_button.setCursor(Qt.CursorShape.PointingHandCursor)
        header.addWidget(self.logout_button, alignment=Qt.AlignmentFlag.AlignRight)
        layout.addLayout(header)

        self.notice = wrapped_label("", "notice", self)
        self.notice.setAccessibleName("Информация о сессии")
        layout.addWidget(self.notice)

        self.consultations = QListWidget(self)
        self.consultations.setObjectName("consultationList")
        self.consultations.setAccessibleName("Список консультаций")
        self.consultations.setUniformItemSizes(True)
        self.consultations.itemClicked.connect(self._open_consultation)
        self.consultations.itemActivated.connect(self._open_consultation)
        self._open_shortcut = QShortcut(self.consultations)
        self._open_shortcut.setKeys(
            [QKeySequence(Qt.Key.Key_Return), QKeySequence(Qt.Key.Key_Enter)]
        )
        self._open_shortcut.setContext(Qt.ShortcutContext.WidgetShortcut)
        self._open_shortcut.activated.connect(self._open_current_consultation)
        layout.addWidget(self.consultations, 1)

        self.history_status = wrapped_label("", "description", self)
        layout.addWidget(self.history_status, 1)
        self.refresh_button = QPushButton("Обновить", self)
        self.refresh_button.setObjectName("secondary")
        self.refresh_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.refresh_button.clicked.connect(self.refresh_requested)
        layout.addWidget(self.refresh_button, alignment=Qt.AlignmentFlag.AlignRight)
        self.present()
        self.clear()

    def present(self, notice: str = "", *, busy: bool = False) -> None:
        self.notice.setText(notice)
        self.notice.setVisible(bool(notice))
        self.set_busy(busy)

    def set_busy(self, busy: bool, *, allow_open: bool = False) -> None:
        self.logout_button.setEnabled(not busy)
        self.refresh_button.setEnabled(not busy)
        self.consultations.setEnabled(not busy or allow_open)

    def show_loading(self) -> None:
        self.refresh_button.setText("Обновить")
        self._show_status("Загружаем историю…")

    def show_error(self, message: str) -> None:
        self.refresh_button.setText("Попробовать ещё раз")
        self._show_status(message)

    def clear(self) -> None:
        self.consultations.clear()
        self._scroll_position = 0
        self.refresh_button.setText("Обновить")
        self._show_status("")

    def set_consultations(self, consultations: tuple[Consultation, ...]) -> None:
        self.clear()
        if not consultations:
            self._show_status("Записей пока нет.")
            return
        for consultation in consultations:
            timestamp = consultation.created_at.astimezone().strftime("%d.%m.%Y · %H:%M")
            status = {"done": "Готово", "error": "Ошибка"}.get(consultation.status, "Обработка")
            item = QListWidgetItem(f"Консультация\n{timestamp}   ·   {status}")
            item.setData(Qt.ItemDataRole.UserRole, consultation)
            self.consultations.addItem(item)
        self.history_status.hide()
        self.consultations.show()

    def restore_focus(self) -> None:
        self.consultations.setFocus(Qt.FocusReason.OtherFocusReason)
        self.consultations.verticalScrollBar().setValue(self._scroll_position)

    def _open_consultation(self, item: QListWidgetItem) -> None:
        if self.consultations.isVisible() and self.consultations.isEnabled():
            self._scroll_position = self.consultations.verticalScrollBar().value()
            self.consultation_opened.emit(item.data(Qt.ItemDataRole.UserRole))

    def _open_current_consultation(self) -> None:
        item = self.consultations.currentItem()
        if item is not None:
            self._open_consultation(item)

    def _show_status(self, message: str) -> None:
        self.consultations.hide()
        self.history_status.setText(message)
        self.history_status.show()
