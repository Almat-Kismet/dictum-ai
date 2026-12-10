from html import escape

from PyQt6.QtCore import QSettings, QSignalBlocker, Qt, pyqtSignal
from PyQt6.QtGui import QTextOption
from PyQt6.QtWidgets import (
    QCheckBox,
    QFrame,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QStackedWidget,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from dictum_agent.consultations import Consultation, ConsultationResult
from dictum_agent.reports import Report
from dictum_agent.ui.auth_screen import wrapped_label

SETTINGS_GROUP = "reportOutput"
RETRY_LABEL = "Попробовать ещё раз"


class ConsultationScreen(QWidget):
    back_requested = pyqtSignal()
    load_requested = pyqtSignal(str)

    def __init__(self, settings: QSettings, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._settings = settings
        self._job_id: str | None = None
        self._report: Report | None = None
        self._bold_preference = settings.value(f"{SETTINGS_GROUP}/bold", True, type=bool)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 12, 16, 10)
        layout.setSpacing(8)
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

        preview_title = QLabel("Консультативный лист", self)
        preview_title.setObjectName("reportTitle")
        layout.addWidget(preview_title)

        self._content = QStackedWidget(self)
        self.preview = QTextEdit(self._content)
        self.preview.setObjectName("reportPreview")
        self.preview.setAccessibleName("Превью консультативного листа")
        self.preview.setReadOnly(True)
        self.preview.setWordWrapMode(QTextOption.WrapMode.WrapAtWordBoundaryOrAnywhere)
        self.preview.document().setDocumentMargin(10)
        self._content.addWidget(self.preview)

        self._status_panel = QFrame(self._content)
        self._status_panel.setObjectName("reportStatusPanel")
        status_layout = QVBoxLayout(self._status_panel)
        status_layout.setContentsMargins(10, 8, 10, 8)
        status_layout.setSpacing(6)
        self.status_label = wrapped_label("", "description", self._status_panel)
        self.status_label.setTextFormat(Qt.TextFormat.PlainText)
        self.retry_button = QPushButton(self._status_panel)
        self.retry_button.setObjectName("secondary")
        self.retry_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.retry_button.clicked.connect(self._reload)
        status_layout.addStretch()
        status_layout.addWidget(self.status_label)
        status_layout.addWidget(self.retry_button, alignment=Qt.AlignmentFlag.AlignHCenter)
        status_layout.addStretch()
        self._content.addWidget(self._status_panel)
        layout.addWidget(self._content, 1)

        self._options = QWidget(self)
        self._options.setAccessibleName("Формат вставки")
        options_layout = QVBoxLayout(self._options)
        options_layout.setContentsMargins(0, 0, 0, 0)
        options_layout.setSpacing(4)
        self.headings_checkbox = QCheckBox("С заголовками", self._options)
        self.bold_checkbox = QCheckBox("Жирные заголовки", self._options)
        self.separate_checkbox = QCheckBox("По отдельности", self._options)
        self.separate_checkbox.setAccessibleDescription(
            "Каждый раздел предназначен для своего поля"
        )
        for checkbox in (self.headings_checkbox, self.bold_checkbox, self.separate_checkbox):
            checkbox.setCursor(Qt.CursorShape.PointingHandCursor)
            options_layout.addWidget(checkbox)
        self.headings_checkbox.setChecked(
            settings.value(f"{SETTINGS_GROUP}/headings", True, type=bool)
        )
        self.separate_checkbox.setChecked(
            settings.value(f"{SETTINGS_GROUP}/separate", False, type=bool)
        )
        self._update_bold_checkbox()
        self.headings_checkbox.toggled.connect(self._options_changed)
        self.bold_checkbox.toggled.connect(self._bold_changed)
        self.separate_checkbox.toggled.connect(self._options_changed)
        layout.addWidget(self._options)

        self.insert_button = QPushButton("Вставить", self)
        self.insert_button.setObjectName("insertReport")
        self.insert_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.insert_button.clicked.connect(self._show_insert_notice)
        layout.addWidget(self.insert_button)
        self.insert_notice = wrapped_label("Вставка в МИС пока недоступна", "description", self)
        layout.addWidget(self.insert_notice)
        self.clear()

    def present(self, consultation: Consultation) -> None:
        self._job_id = consultation.job_id
        self.time_label.setText(consultation.created_at.astimezone().strftime("%H:%M"))
        self._reload()

    def clear(self) -> None:
        self._job_id = None
        self.time_label.clear()
        self._show_status("")

    def show_result(self, result: ConsultationResult) -> None:
        if result.report is not None:
            self._report = result.report
            self._render_preview()
            self._content.setCurrentWidget(self.preview)
            self._options.setEnabled(True)
            self.insert_button.setEnabled(True)
            return

        match result.status:
            case "done":
                self.show_error("Не удалось получить текст консультативного листа.")
            case "error":
                self._show_status("Не удалось обработать запись.")
            case "unavailable":
                self._show_status("Запись недоступна или срок её хранения истёк.")
            case "processing":
                self._show_status("Консультативный лист ещё формируется.", "Проверить статус")

    def show_error(self, message: str) -> None:
        self._show_status(message, RETRY_LABEL)

    def _reload(self) -> None:
        if self._job_id is not None:
            self._show_status("Загружаем консультативный лист…")
            self.load_requested.emit(self._job_id)

    def _show_status(self, message: str, action: str = "") -> None:
        self._report = None
        self.preview.clear()
        self._content.setCurrentWidget(self._status_panel)
        self.status_label.setText(message)
        self.retry_button.setText(action)
        self.retry_button.setVisible(bool(action))
        self._options.setEnabled(False)
        self.insert_button.setEnabled(False)
        self.insert_notice.hide()

    def _show_insert_notice(self) -> None:
        self.insert_notice.show()

    def _bold_changed(self, checked: bool) -> None:
        self._bold_preference = checked
        self._options_changed()

    def _update_bold_checkbox(self) -> None:
        show_headings = self.headings_checkbox.isChecked()
        self.bold_checkbox.setEnabled(show_headings)
        with QSignalBlocker(self.bold_checkbox):
            self.bold_checkbox.setChecked(show_headings and self._bold_preference)

    def _options_changed(self) -> None:
        self._update_bold_checkbox()
        self._settings.setValue(f"{SETTINGS_GROUP}/headings", self.headings_checkbox.isChecked())
        self._settings.setValue(f"{SETTINGS_GROUP}/bold", self._bold_preference)
        self._settings.setValue(f"{SETTINGS_GROUP}/separate", self.separate_checkbox.isChecked())
        self._render_preview()

    def _render_preview(self) -> None:
        if self._report is None:
            return

        headings = self.headings_checkbox.isChecked()
        bold = self.bold_checkbox.isChecked()
        separate = self.separate_checkbox.isChecked()
        sections = []
        for section in self._report.sections:
            title = escape(section.title) if headings and section.title.strip() else ""
            if title and bold:
                title = f"<strong>{title}</strong>"
            content = escape(section.content).replace("\r\n", "\n").replace("\n", "<br>")
            heading = f"{title}<br>" if title and content else title
            if heading or content:
                sections.append(f'<p style="white-space: pre-wrap">{heading}{content}</p>')

        markup = ('<hr color="#B9C8BA">' if separate else "").join(sections)
        if self._report.note:
            note = escape(self._report.note).replace("\r\n", "\n").replace("\n", "<br>")
            markup += f'<p style="color: #536655; white-space: pre-wrap">{note}</p>'

        scrollbar = self.preview.verticalScrollBar()
        position = scrollbar.value()
        self.preview.setHtml(markup)
        scrollbar.setValue(position)
