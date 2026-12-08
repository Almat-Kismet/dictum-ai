from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import QLabel, QPushButton, QSizePolicy, QVBoxLayout, QWidget

from dictum_agent.ui.brand_mark import BrandMark
from dictum_agent.ui.styles import APP_NAME


def wrapped_label(text: str, name: str, parent: QWidget) -> QLabel:
    label = QLabel(text, parent)
    label.setObjectName(name)
    label.setWordWrap(True)
    label.setAlignment(Qt.AlignmentFlag.AlignCenter)
    label.setSizePolicy(QSizePolicy.Policy.Preferred, QSizePolicy.Policy.Minimum)
    return label


class AuthScreen(QWidget):
    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(20, 2, 20, 0)
        layout.setSpacing(8)
        layout.addStretch(2)
        layout.addWidget(BrandMark(48, self), alignment=Qt.AlignmentFlag.AlignHCenter)
        layout.addWidget(wrapped_label(APP_NAME, "titleCaption", self))
        layout.addSpacing(2)
        layout.addWidget(wrapped_label("Войдите в аккаунт", "authTitle", self))
        layout.addWidget(
            wrapped_label(
                "Войдите, чтобы получать готовые консультации и переносить их в МИС",
                "description",
                self,
            )
        )
        layout.addSpacing(4)
        self.sign_in_button = QPushButton(self)
        self.sign_in_button.setObjectName("signIn")
        self.sign_in_button.setCursor(Qt.CursorShape.PointingHandCursor)
        layout.addWidget(self.sign_in_button)

        self.cancel_button = QPushButton("Отменить вход", self)
        self.cancel_button.setObjectName("secondary")
        self.cancel_button.setCursor(Qt.CursorShape.PointingHandCursor)
        layout.addWidget(self.cancel_button, alignment=Qt.AlignmentFlag.AlignHCenter)
        self.notice = wrapped_label("", "notice", self)
        self.notice.setAccessibleName("Информация об авторизации")
        layout.addWidget(self.notice)
        layout.addStretch(2)
        self.present()

    def present(
        self,
        notice: str = "",
        *,
        action: str = "Войти через app.dictum.kz",
        busy: bool = False,
        can_cancel: bool = False,
    ) -> None:
        self.sign_in_button.setText(action)
        self.sign_in_button.setEnabled(not busy)
        self.cancel_button.setVisible(can_cancel)
        self.notice.setText(notice)
        self.notice.setVisible(bool(notice))
