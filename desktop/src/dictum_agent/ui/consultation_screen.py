from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtWidgets import QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget

from dictum_agent.consultations import Consultation


class ConsultationScreen(QWidget):
    back_requested = pyqtSignal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 12, 16, 10)
        header = QHBoxLayout()
        header.setSpacing(12)
        self.back_button = QPushButton("Назад", self)
        self.back_button.setObjectName("secondary")
        self.back_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.back_button.clicked.connect(self.back_requested)
        header.addWidget(self.back_button)
        self.time_label = QLabel(self)
        self.time_label.setObjectName("consultationTime")
        header.addWidget(self.time_label, 1)
        layout.addLayout(header)
        layout.addStretch()

    def present(self, consultation: Consultation) -> None:
        self.time_label.setText(consultation.created_at.astimezone().strftime("%H:%M"))

    def clear(self) -> None:
        self.time_label.clear()
