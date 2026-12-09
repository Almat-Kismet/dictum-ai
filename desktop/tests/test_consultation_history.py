import json
import os
import time
import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, get_ident
from unittest.mock import patch
from urllib.parse import urlsplit

import httpx
from PyQt6.QtCore import QPoint, QRect, QSettings, Qt
from PyQt6.QtGui import QFont
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QApplication
from test_desktop_auth import MemoryCredentials

from dictum_agent.auth import AuthService
from dictum_agent.ui.floating_window import FloatingWindow
from dictum_agent.ui.styles import MINIMUM_SIZE, STYLE_SHEET


def job(job_id: str, hour: int = 21, status: str = "done") -> dict[str, str]:
    return {
        "job_id": job_id,
        "status": status,
        "created_at": f"2026-12-08T{hour:02}:30:00Z",
        "result_text": "Medical report text",
    }


def result(text: str | None = "Текст консультации", status: str = "done") -> httpx.Response:
    return httpx.Response(200, json={"status": status, "result_text": text})


class ConsultationHistoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])
        cls.app.setStyle("Fusion")
        cls.app.setStyleSheet(STYLE_SHEET)

    def setUp(self):
        self.gui_thread = get_ident()
        self.credentials = MemoryCredentials()
        folder = self.enterContext(TemporaryDirectory())
        self.settings_file = str(Path(folder) / "agent.ini")
        self.create_window()
        self.request = self.enterContext(patch("dictum_agent.auth.httpx.request"))

    def create_window(self):
        settings = QSettings(self.settings_file, QSettings.Format.IniFormat)
        self.window = FloatingWindow(settings, AuthService(credentials=self.credentials))
        self.window.resize(*MINIMUM_SIZE)
        self.window.show()
        self.addCleanup(self.window.close)
        self.history = self.window.history
        self.rows = self.history.consultations
        self.detail = self.window.consultation

    def wait_for(self, condition):
        deadline = time.monotonic() + 3
        while not condition() and time.monotonic() < deadline:
            QTest.qWait(10)
        self.assertTrue(condition(), "Timed out waiting for the agent UI")

    def restore(self, history_response: httpx.Response, *responses: httpx.Response) -> None:
        self.credentials.save("first-account")
        self.request.side_effect = [
            httpx.Response(200, json={"status": "authenticated", "is_temporary_password": False}),
            history_response,
            *responses,
        ]
        self.window.intro.finished.emit()
        self.wait_for(self.history_ready)
        self.assertEqual(self.request.call_args.args[0], "GET")
        self.assertEqual(urlsplit(self.request.call_args.args[1]).path, "/jobs/history")
        self.assertEqual(
            self.request.call_args.kwargs["headers"], {"Authorization": "Bearer first-account"}
        )

    def login(self, token: str, jobs: list[dict[str, str]]) -> None:
        self.request.side_effect = [
            httpx.Response(200, json={"access_token": token, "token_type": "bearer"}),
            httpx.Response(200, json=jobs),
        ]
        with (
            patch("dictum_agent.auth.CallbackServer") as callback,
            patch("dictum_agent.ui.auth_controller.QDesktopServices.openUrl", return_value=True),
        ):
            listener = callback.return_value.__enter__.return_value
            listener.port = 49152
            listener.wait_for_code.return_value = "c" * 43
            self.window.auth.sign_in_button.click()
            self.wait_for(self.history_ready)
        self.assertEqual(
            self.request.call_args.kwargs["headers"], {"Authorization": f"Bearer {token}"}
        )

    def history_ready(self) -> bool:
        button = self.history.refresh_button
        return button.isVisible() and button.isEnabled()

    def open_row(self, row: int = 0) -> None:
        self.rows.setCurrentRow(row)
        self.rows.setFocus()
        QTest.keyClick(self.rows, Qt.Key.Key_Return)
        self.assertIs(self.window.stack.currentWidget(), self.detail)

    @unittest.skipUnless(hasattr(time, "tzset"), "Changing the process time zone requires tzset")
    def test_utc_to_local_date_crosses_midnight(self):
        self.addCleanup(time.tzset)
        self.enterContext(patch.dict(os.environ, {"TZ": "Asia/Almaty"}))
        time.tzset()
        self.restore(httpx.Response(200, json=[job("latest", 22)]), result())
        row = self.rows.item(0)
        self.assertEqual(row.text(), "Консультация\n09.12.2026 · 03:30   ·   Готово")
        QTest.mouseClick(
            self.rows.viewport(),
            Qt.MouseButton.LeftButton,
            pos=self.rows.visualItemRect(row).center(),
        )
        self.assertEqual(self.window.consultation.time_label.text(), "03:30")
        self.wait_for(self.detail.insert_button.isEnabled)

    def test_history_navigation(self):
        jobs = [job(f"job-{hour}", hour, "processing_llm") for hour in range(2, 21)]
        jobs.extend([job("failed", 21, "error"), job("latest", 22)])
        self.restore(
            httpx.Response(200, json=jobs),
            result(None, "processing_llm"),
            result(None, "error"),
        )
        self.assertEqual(self.rows.count(), 21)
        self.assertEqual(self.rows.item(0).data(Qt.ItemDataRole.UserRole).job_id, "latest")
        self.assertIn("Готово", self.rows.item(0).text())
        self.assertIn("Ошибка", self.rows.item(1).text())
        self.assertNotIn("Medical report text", self.rows.item(0).text())
        self.assertFalse(hasattr(self.rows.item(0).data(Qt.ItemDataRole.UserRole), "result_text"))
        row = self.rows.item(9)
        self.rows.scrollToItem(row)
        scroll = self.rows.verticalScrollBar().value()
        self.assertGreater(scroll, 0)
        QTest.mouseClick(
            self.rows.viewport(),
            Qt.MouseButton.LeftButton,
            pos=self.rows.visualItemRect(row).center(),
        )
        self.assertIs(self.window.stack.currentWidget(), self.window.consultation)
        clicked_time = datetime.fromisoformat("2026-12-08T13:30:00Z").astimezone().strftime("%H:%M")
        self.assertEqual(self.window.consultation.time_label.text(), clicked_time)
        self.window.consultation.back_button.click()
        self.assertIs(self.window.stack.currentWidget(), self.history)
        self.assertIs(self.rows.currentItem(), row)
        self.assertEqual(self.rows.verticalScrollBar().value(), scroll)
        self.assertTrue(self.rows.hasFocus())
        self.rows.scrollToTop()
        self.rows.setCurrentRow(1)
        QTest.keyClick(self.rows, Qt.Key.Key_Return)
        self.assertIs(self.window.stack.currentWidget(), self.window.consultation)
        failed_time = datetime.fromisoformat("2026-12-08T21:30:00Z").astimezone().strftime("%H:%M")
        self.assertEqual(self.window.consultation.time_label.text(), failed_time)
        self.wait_for(lambda: self.detail.status_label.text() == "Не удалось обработать запись.")
        self.assertFalse(self.detail.retry_button.isVisible())
        self.assertEqual(self.request.call_count, 4)

    def test_waiting_and_retry_after_network_server_and_invalid_responses(self):
        self.restore(httpx.Response(200, json=[]))
        self.assertEqual(self.history.history_status.text(), "Записей пока нет.")
        started = Event()
        release = Event()

        def wait_for_response(*_args, **_kwargs):
            if get_ident() == self.gui_thread:
                raise AssertionError("HTTP request ran on the GUI thread")
            started.set()
            release.wait(3)
            raise httpx.ConnectError("Offline")

        self.request.side_effect = wait_for_response
        self.history.refresh_button.click()
        try:
            self.wait_for(started.is_set)
            self.assertFalse(self.history.logout_button.isEnabled())
            self.assertFalse(self.history.refresh_button.isEnabled())
            self.assertEqual(self.history.history_status.text(), "Загружаем историю…")
        finally:
            release.set()
        self.wait_for(self.history.refresh_button.isEnabled)
        self.assertIn("Проверьте подключение", self.history.history_status.text())
        self.request.side_effect = [
            httpx.Response(503),
            httpx.Response(200, json=[{"job_id": "bad", "created_at": "invalid"}]),
            httpx.Response(200, json=[job("new", status="processing_llm")]),
        ]
        for message in ("Сервис временно недоступен", "некорректный ответ"):
            self.assertEqual(self.history.refresh_button.text(), "Попробовать ещё раз")
            self.history.refresh_button.click()
            self.wait_for(self.history.refresh_button.isEnabled)
            self.assertIn(message, self.history.history_status.text())
        self.history.refresh_button.click()
        self.wait_for(self.rows.isVisible)
        self.assertIn("Обработка", self.rows.item(0).text())

    def test_expiry_and_logout_clear_history_before_another_account_signs_in(self):
        self.restore(httpx.Response(200, json=[job("first")]), result())
        self.open_row()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.assertTrue(self.window.consultation.time_label.text())
        self.window.consultation.back_button.click()
        self.request.side_effect = [httpx.Response(401)]
        self.history.refresh_button.click()
        self.wait_for(lambda: self.window.stack.currentWidget() is self.window.auth)
        self.assertIn("Сессия истекла", self.window.auth.notice.text())
        self.assertIsNone(self.credentials.token)
        self.assertEqual(self.rows.count(), 0)
        self.assertEqual(self.window.consultation.time_label.text(), "")

        self.login("second-account", [job("second")])
        self.assertEqual(self.rows.count(), 1)
        self.assertEqual(self.rows.item(0).data(Qt.ItemDataRole.UserRole).job_id, "second")
        self.request.side_effect = [httpx.Response(200, json={"status": "logged_out"})]
        self.history.logout_button.click()
        self.wait_for(lambda: self.window.stack.currentWidget() is self.window.auth)
        self.assertIsNone(self.credentials.token)
        self.assertEqual(self.rows.count(), 0)

    def test_preview_updates_format_and_insert_stub(self):
        body = 'Строка  с пробелами\n<img src="file:///private.txt">'
        data = json.dumps(
            {
                "sections": [
                    {"title": "Жалобы", "content": body},
                    {"title": "Анамнез", "content": "Вторая часть"},
                    {"title": "", "content": "* Сгенерировано ИИ. Требуется проверка врачом."},
                ]
            }
        )
        self.restore(httpx.Response(200, json=[job("latest")]), result(data))
        self.open_row()
        self.wait_for(self.detail.insert_button.isEnabled)
        method, url = self.request.call_args.args
        self.assertEqual((method, urlsplit(url).path), ("GET", "/status/latest"))
        self.assertEqual(
            self.request.call_args.kwargs["headers"], {"Authorization": "Bearer first-account"}
        )
        preview = self.detail.preview
        document = preview.document()
        self.assertTrue(preview.isReadOnly())
        self.assertIn(body, preview.toPlainText())
        self.assertNotIn("<img", document.toHtml())
        self.assertLess(
            preview.toPlainText().index("Жалобы"), preview.toPlainText().index("Анамнез")
        )
        self.assertTrue(preview.toPlainText().rstrip().endswith("Требуется проверка врачом."))
        self.assertNotIn("<hr", document.toHtml())
        self.assertEqual(document.find("Жалобы").charFormat().fontWeight(), QFont.Weight.Bold)
        self.assertEqual(document.find("Строка").charFormat().fontWeight(), QFont.Weight.Normal)

        self.detail.headings_checkbox.click()
        self.assertNotIn("Жалобы", preview.toPlainText())
        self.assertFalse(self.detail.bold_checkbox.isEnabled())
        self.assertFalse(self.detail.bold_checkbox.isChecked())
        self.detail.separate_checkbox.click()
        self.assertEqual(document.toHtml().count("<hr"), 1)
        self.detail.headings_checkbox.click()
        self.assertTrue(self.detail.bold_checkbox.isEnabled())
        self.assertTrue(self.detail.bold_checkbox.isChecked())
        self.detail.bold_checkbox.click()
        self.assertEqual(document.find("Жалобы").charFormat().fontWeight(), QFont.Weight.Normal)
        self.detail.separate_checkbox.click()
        self.assertNotIn("<hr", document.toHtml())

        self.detail.insert_button.click()
        self.assertTrue(self.detail.insert_notice.isVisible())
        self.assertEqual(self.detail.insert_notice.text(), "Вставка в МИС пока недоступна")
        self.assertEqual(self.request.call_count, 3)
        self.detail.back_button.click()
        self.assertEqual(preview.toPlainText(), "")

    def test_format_preferences_survive_reopening_the_agent_and_switching_account(self):
        self.restore(httpx.Response(200, json=[job("first")]), result())
        self.open_row()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.detail.bold_checkbox.click()
        self.detail.headings_checkbox.click()
        self.detail.separate_checkbox.click()
        self.window.close()

        self.create_window()
        self.restore(httpx.Response(200, json=[job("first")]))
        self.request.side_effect = [httpx.Response(200, json={"status": "logged_out"})]
        self.history.logout_button.click()
        self.wait_for(self.window.auth.sign_in_button.isVisible)
        self.login("second-account", [job("second")])
        self.request.side_effect = [result("Лист второго аккаунта")]
        self.open_row()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.assertFalse(self.detail.headings_checkbox.isChecked())
        self.assertFalse(self.detail.bold_checkbox.isEnabled())
        self.assertTrue(self.detail.separate_checkbox.isChecked())
        self.detail.headings_checkbox.click()
        self.assertFalse(self.detail.bold_checkbox.isChecked())

    def test_processing_and_retry_states_then_legacy_report(self):
        legacy = (
            "Жалобы: Головная боль\r\n\r\nАнамнез\r\nВторой день"
            "\r\n\r\n---\r\n* Сгенерировано ИИ. Требуется проверка врачом."
        )
        self.restore(httpx.Response(200, json=[job("latest")]), result(None, "processing_llm"))
        self.open_row()
        self.wait_for(self.detail.retry_button.isVisible)
        self.assertEqual(self.detail.retry_button.text(), "Проверить статус")
        self.assertFalse(self.detail.insert_button.isEnabled())
        self.request.side_effect = [
            httpx.ConnectError("Offline"),
            httpx.Response(200, json={"status": "done", "result_text": {}}),
            result("Decryption Error"),
            result(" \n "),
            result('{"sections": []}'),
            result(legacy),
        ]
        for message in (
            "Проверьте подключение",
            "некорректный ответ",
            "Не удалось получить текст",
            "Не удалось получить текст",
            "Не удалось получить текст",
        ):
            self.detail.retry_button.click()
            self.wait_for(self.detail.retry_button.isVisible)
            self.assertEqual(self.detail.retry_button.text(), "Попробовать ещё раз")
            self.assertIn(message, self.detail.status_label.text())
            self.assertFalse(self.detail.insert_button.isEnabled())
        self.detail.retry_button.click()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.detail.separate_checkbox.click()
        self.assertEqual(self.detail.preview.document().toHtml().count("<hr"), 1)
        self.assertIn("Жалобы\nГоловная боль", self.detail.preview.toPlainText())
        self.assertIn("Анамнез\nВторой день", self.detail.preview.toPlainText())
        self.assertIn("Требуется проверка врачом.", self.detail.preview.toPlainText())

    def test_unavailable_detail_and_expired_session(self):
        self.restore(
            httpx.Response(200, json=[job("gone", 22), job("expired")]),
            httpx.Response(410),
            httpx.Response(401),
        )
        self.open_row()
        self.wait_for(lambda: "срок её хранения истёк" in self.detail.status_label.text())
        self.assertFalse(self.detail.retry_button.isVisible())
        self.assertFalse(self.detail.insert_button.isEnabled())
        self.detail.back_button.click()
        self.open_row(1)
        self.wait_for(self.window.auth.sign_in_button.isVisible)
        self.assertIn("Сессия истекла", self.window.auth.notice.text())
        self.assertIsNone(self.credentials.token)
        self.assertEqual(self.rows.count(), 0)
        self.assertEqual(self.detail.time_label.text(), "")
        self.assertEqual(self.detail.preview.toPlainText(), "")

    def test_back_while_loading_and_open_another_consultation(self):
        self.restore(httpx.Response(200, json=[job("first", 22), job("second")]))
        started = Event()
        release = Event()
        second_started = Event()
        release_second = Event()

        def slow_request(_method, url, **_kwargs):
            if get_ident() == self.gui_thread:
                raise AssertionError("HTTP request ran on the GUI thread")
            if urlsplit(url).path == "/status/first":
                started.set()
                release.wait(3)
                return result("Лист первой консультации")
            second_started.set()
            release_second.wait(3)
            return result("Лист второй консультации")

        self.request.side_effect = slow_request
        self.open_row()
        try:
            self.wait_for(started.is_set)
            self.assertTrue(self.detail.back_button.isEnabled())
            self.assertIn("Загружаем", self.detail.status_label.text())
            self.detail.back_button.click()
            self.assertEqual(self.rows.currentRow(), 0)
            self.open_row(1)
            release.set()
            self.wait_for(second_started.is_set)
            self.assertEqual(self.detail.preview.toPlainText(), "")
            self.assertFalse(self.detail.insert_button.isEnabled())
        finally:
            release.set()
            release_second.set()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.assertEqual(self.detail.preview.toPlainText(), "Лист второй консультации")

    def test_long_plain_text_fits_minimum_window_and_scrolls(self):
        body = "Вступление без известных заголовков.\n" + "Подробная запись.\n" * 100
        self.restore(httpx.Response(200, json=[job("latest")]), result(body))
        self.open_row()
        self.wait_for(self.detail.insert_button.isEnabled)
        self.detail.insert_button.click()
        self.app.processEvents()
        self.assertEqual((self.window.width(), self.window.height()), MINIMUM_SIZE)
        self.assertGreater(self.detail.preview.verticalScrollBar().maximum(), 0)
        self.assertEqual(self.detail.preview.horizontalScrollBar().maximum(), 0)
        self.assertEqual(self.detail.preview.toPlainText(), body)
        for widget in (
            self.detail.back_button,
            self.detail.preview,
            self.detail.headings_checkbox,
            self.detail.bold_checkbox,
            self.detail.separate_checkbox,
            self.detail.insert_button,
            self.detail.insert_notice,
        ):
            self.assertTrue(widget.isVisible())
            self.assertTrue(
                self.detail.rect().contains(
                    QRect(widget.mapTo(self.detail, QPoint()), widget.size())
                )
            )
