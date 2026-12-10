"""Connect authentication workers to the Qt screens."""

import logging
from dataclasses import dataclass
from queue import Empty, SimpleQueue
from threading import Event, Thread
from typing import Literal

from PyQt6.QtCore import QObject, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import QDesktopServices

from dictum_agent.auth import AuthError, AuthResult, AuthService, SessionExpired
from dictum_agent.auth_callback import LoginCancelled
from dictum_agent.consultations import Consultation, ConsultationResult
from dictum_agent.ui.auth_screen import AuthScreen
from dictum_agent.ui.consultation_screen import ConsultationScreen
from dictum_agent.ui.history_screen import HistoryScreen

logger = logging.getLogger(__name__)
Operation = Literal["restore", "login", "logout", "history", "consultation"]
WorkerResult = AuthResult | tuple[Consultation, ...] | ConsultationResult


@dataclass(frozen=True)
class ConsultationLoad:
    job_id: str


@dataclass(frozen=True)
class WorkerUpdate:
    kind: Literal["browser", "exchanging", "done", "error", "expired"]
    message: str = ""
    result: WorkerResult | None = None


class AuthController(QObject):
    authenticated = pyqtSignal(bool)
    signed_out = pyqtSignal()

    def __init__(
        self,
        auth: AuthScreen,
        history: HistoryScreen,
        consultation: ConsultationScreen,
        service: AuthService,
        parent: QObject,
    ) -> None:
        super().__init__(parent)
        self._auth = auth
        self._history = history
        self._consultation = consultation
        self._service = service
        self._updates: SimpleQueue[WorkerUpdate] = SimpleQueue()
        self._operation: Operation | None = None
        self._requested_consultation: ConsultationLoad | None = None
        self._active_consultation: ConsultationLoad | None = None
        self._cancelled = Event()
        self._cancel_message = ""
        self._retry_restore = False
        self._poll_timer = QTimer(self)
        self._poll_timer.setInterval(40)
        self._poll_timer.timeout.connect(self._poll)
        auth.sign_in_button.clicked.connect(self._sign_in)
        auth.cancel_button.clicked.connect(self._cancel)
        history.logout_button.clicked.connect(self._logout)
        history.refresh_requested.connect(self._load_history)
        consultation.load_requested.connect(self._load_consultation)

    def restore(self) -> None:
        if self._operation is None:
            self._auth.present("Проверяем сохранённую сессию…", busy=True)
            self._start("restore")

    def _sign_in(self) -> None:
        if self._operation is not None:
            return
        if self._retry_restore:
            self.restore()
            return
        self._auth.present("Открываем браузер…", busy=True, can_cancel=True)
        self._start("login")

    def _logout(self) -> None:
        if self._operation is None:
            self._history.present("Завершаем сессию…", busy=True)
            self._start("logout")

    def _load_history(self) -> None:
        if self._operation is None:
            self._history.set_busy(True)
            self._history.show_loading()
            self._start("history")

    def _load_consultation(self, job_id: str) -> None:
        self._requested_consultation = ConsultationLoad(job_id)
        self._start_requested_consultation()

    def _start_requested_consultation(self) -> None:
        request = self._requested_consultation
        if self._operation is None and request is not None:
            self._active_consultation = request
            self._history.set_busy(True, allow_open=True)
            self._start("consultation", job_id=request.job_id)

    def leave_consultation(self) -> None:
        self._requested_consultation = None

    def _cancel(self) -> None:
        self._stop_login("Вход отменён.")

    def _stop_login(self, message: str) -> None:
        self._cancel_message = message
        self._auth.present(message, busy=True)
        self._cancelled.set()

    def stop(self) -> None:
        self.leave_consultation()
        self._cancelled.set()
        self._poll_timer.stop()

    def _start(self, operation: Operation, *, job_id: str = "") -> None:
        self._operation = operation
        self._cancelled = Event()
        self._cancel_message = ""
        Thread(
            target=self._run,
            args=(operation, self._cancelled, job_id),
            name=f"dictum-auth-{operation}",
            daemon=True,
        ).start()
        self._poll_timer.start()

    def _run(self, operation: Operation, cancelled: Event, job_id: str) -> None:
        # The worker only writes to the queue. Qt widgets and browser launch stay on the GUI thread.
        try:
            result: WorkerResult
            match operation:
                case "restore":
                    result = self._service.restore()
                case "login":
                    result = self._service.login(
                        cancelled,
                        lambda url: self._updates.put(WorkerUpdate("browser", url)),
                        lambda: self._updates.put(WorkerUpdate("exchanging")),
                    )
                case "logout":
                    result = self._service.logout()
                case "history":
                    result = self._service.history()
                case "consultation":
                    result = self._service.consultation(job_id)
        except LoginCancelled:
            self._updates.put(WorkerUpdate("done", result=AuthResult()))
        except SessionExpired as error:
            self._updates.put(WorkerUpdate("expired", str(error)))
        except AuthError as error:
            self._updates.put(WorkerUpdate("error", str(error)))
        except Exception as error:  # noqa: BLE001 - report worker failures without leaking tokens
            logger.error("Desktop API worker failed (%s: %s)", operation, type(error).__name__)
            self._updates.put(
                WorkerUpdate("error", "Не удалось выполнить запрос. Попробуйте ещё раз.")
            )
        else:
            if operation != "consultation" or not cancelled.is_set():
                self._updates.put(WorkerUpdate("done", result=result))

    def _poll(self) -> None:
        while True:
            try:
                update = self._updates.get_nowait()
            except Empty:
                return
            if update.kind == "browser" and not self._cancelled.is_set():
                if QDesktopServices.openUrl(QUrl(update.message)):
                    self._auth.present("Завершите вход в браузере.", busy=True, can_cancel=True)
                else:
                    self._stop_login("Не удалось открыть браузер. Попробуйте ещё раз.")
            elif update.kind == "exchanging" and not self._cancelled.is_set():
                self._auth.present("Завершаем вход…", busy=True)
            elif update.kind in {"done", "error", "expired"}:
                self._finish(update)

    def _finish(self, update: WorkerUpdate) -> None:
        operation = self._operation
        self._operation = None
        self._poll_timer.stop()
        self._retry_restore = operation == "restore" and update.kind == "error"
        result = update.result
        if update.kind == "expired":
            self._signed_out(update.message)
        elif operation == "consultation":
            self._finish_consultation(update)
        elif operation == "history":
            self._history.set_busy(False)
            if isinstance(result, tuple):
                self._history.set_consultations(result)
            else:
                self._history.show_error(update.message)
        elif isinstance(result, AuthResult) and result.signed_in:
            self._history.present(result.message)
            self.authenticated.emit(operation == "login")
            self._load_history()
        elif operation == "logout":
            if isinstance(result, AuthResult):
                self._signed_out(result.message)
            else:
                self._history.present(update.message)
        elif self._retry_restore:
            self._auth.present(update.message, action="Повторить проверку")
        else:
            message = result.message if isinstance(result, AuthResult) else ""
            self._auth.present(self._cancel_message or update.message or message)

    def _finish_consultation(self, update: WorkerUpdate) -> None:
        active = self._active_consultation
        self._active_consultation = None
        if active is self._requested_consultation:
            self._requested_consultation = None
            if isinstance(update.result, ConsultationResult):
                self._consultation.show_result(update.result)
            else:
                self._consultation.show_error(update.message)
        if self._requested_consultation is None:
            self._history.set_busy(False)
        else:
            self._start_requested_consultation()

    def _signed_out(self, message: str) -> None:
        self.leave_consultation()
        self._active_consultation = None
        self._history.present()
        self._history.clear()
        self._auth.present(message)
        self.signed_out.emit()
