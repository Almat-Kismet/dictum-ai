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
        self.sign_in_button = QPushButton("Войти через app.dictum.kz", self)
        self.sign_in_button.setObjectName("signIn")
        self.sign_in_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.sign_in_button.clicked.connect(self._show_notice)
        layout.addWidget(self.sign_in_button)

        # Reserve the message's space so repeated clicks neither duplicate nor shift content.
        self.notice = wrapped_label(
            "Вход через app.dictum.kz появится в следующей версии",
            "notice",
            self,
        )
        self.notice.setAccessibleName("Информация об авторизации")
        policy = self.notice.sizePolicy()
        policy.setRetainSizeWhenHidden(True)
        self.notice.setSizePolicy(policy)
        self.notice.hide()
        layout.addWidget(self.notice)
        layout.addStretch(2)
        layout.addWidget(
            wrapped_label(
                "Авторизация будет доступна в следующей версии",
                "footnote",
                self,
            )
        )

    def _show_notice(self) -> None:
        self.notice.show()
