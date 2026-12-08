from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget

from dictum_agent.ui.auth_screen import wrapped_label


class HistoryScreen(QWidget):
    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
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
        layout.addStretch()
        layout.addWidget(wrapped_label("Здесь появится история консультаций", "description", self))
        layout.addStretch()
        self.present()

    def present(self, notice: str = "", *, busy: bool = False) -> None:
        self.logout_button.setEnabled(not busy)
        self.notice.setText(notice)
        self.notice.setVisible(bool(notice))
