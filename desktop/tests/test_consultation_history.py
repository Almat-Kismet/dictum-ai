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
from PyQt6.QtCore import QSettings, Qt
from PyQt6.QtTest import QTest
from PyQt6.QtWidgets import QApplication

from dictum_agent.auth import AuthService
from dictum_agent.ui.floating_window import FloatingWindow
from dictum_agent.ui.styles import MINIMUM_SIZE, STYLE_SHEET
from test_desktop_auth import MemoryCredentials


def job(job_id: str, hour: int = 21, status: str = "done") -> dict[str, str]:
    return {
        "job_id": job_id,
        "status": status,
        "created_at": f"2026-12-08T{hour:02}:30:00Z",
        "result_text": "Medical report text",
    }


class ConsultationHistoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])
        cls.app.setStyleSheet(STYLE_SHEET)

    def setUp(self):
        self.gui_thread = get_ident()
        self.credentials = MemoryCredentials()
        folder = self.enterContext(TemporaryDirectory())
        settings = QSettings(str(Path(folder) / "agent.ini"), QSettings.Format.IniFormat)
        self.window = FloatingWindow(settings, AuthService(credentials=self.credentials))
        self.window.resize(*MINIMUM_SIZE)
        self.window.show()
        self.addCleanup(self.window.close)
        self.history = self.window.history
        self.rows = self.history.consultations
        self.request = self.enterContext(patch("dictum_agent.auth.httpx.request"))

    def wait_for(self, condition):
        deadline = time.monotonic() + 3
        while not condition() and time.monotonic() < deadline:
            QTest.qWait(10)
        self.assertTrue(condition(), "Timed out waiting for the agent UI")

    def restore(self, history_response: httpx.Response) -> None:
        self.credentials.save("first-account")
        self.request.side_effect = [
            httpx.Response(200, json={"status": "authenticated", "is_temporary_password": False}),
            history_response,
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

    @unittest.skipUnless(hasattr(time, "tzset"), "Changing the process time zone requires tzset")
    def test_utc_to_local_date_crosses_midnight(self):
        self.addCleanup(time.tzset)
        self.enterContext(patch.dict(os.environ, {"TZ": "Asia/Almaty"}))
        time.tzset()
        self.restore(httpx.Response(200, json=[job("latest", 22)]))
        row = self.rows.item(0)
        self.assertEqual(row.text(), "Консультация\n09.12.2026 · 03:30   ·   Готово")
        QTest.mouseClick(
            self.rows.viewport(),
            Qt.MouseButton.LeftButton,
            pos=self.rows.visualItemRect(row).center(),
        )
        self.assertEqual(self.window.consultation.time_label.text(), "03:30")

    def test_history_navigation(self):
        jobs = [job(f"job-{hour}", hour, "processing_llm") for hour in range(2, 21)]
        jobs.extend([job("failed", 21, "error"), job("latest", 22)])
        self.restore(httpx.Response(200, json=jobs))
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
        self.assertEqual(self.request.call_count, 2)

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
        self.restore(httpx.Response(200, json=[job("first")]))
        self.rows.setCurrentRow(0)
        self.rows.setFocus()
        QTest.keyClick(self.rows, Qt.Key.Key_Return)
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
