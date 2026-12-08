"""Temporary IPv4 loopback listener for the system browser."""

import re
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from queue import Empty, Queue
from secrets import compare_digest
from socketserver import TCPServer
from threading import Event, Lock
from time import monotonic
from typing import cast
from urllib.parse import parse_qs

AUTH_VALUE = re.compile(r"[A-Za-z0-9_-]{43}")
BROWSER_TIMEOUT_SECONDS = 600


class LoginCancelled(Exception):
    pass


class CallbackHandler(BaseHTTPRequestHandler):
    timeout = 1.0

    def do_GET(self) -> None:
        server = cast(CallbackServer, self.server)
        path, _, query = self.path.partition("?")
        if path != "/callback" or self.headers.get_all("Host") != [server.host]:
            self.reply(404, "Откройте Dictum AI Agent, чтобы начать вход.")
            return
        try:
            params = parse_qs(query, strict_parsing=True, max_num_fields=2)
        except ValueError:
            params = {}
        if not server.accept(params):
            self.reply(400, "Ссылка устарела. Вернитесь в Dictum AI Agent и начните вход заново.")
            return
        self.reply(200, "Вернитесь в Dictum AI Agent. Агент завершит вход и откроет историю.")

    def reply(self, status: int, message: str) -> None:
        page = (
            '<!doctype html><html lang="ru"><meta charset="utf-8">'
            f"<title>Dictum AI Agent</title><main><h1>Dictum AI Agent</h1><p>{message}</p></main>"
        ).encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(page)

    def log_message(self, format: str, *args: object) -> None:
        # The request target contains a one-time code.
        pass


class CallbackServer(ThreadingHTTPServer):
    allow_reuse_address = False
    timeout = 0.2

    def __init__(self, state: str, cancelled: Event, wait_seconds: float) -> None:
        self.state = state
        self.cancelled = cancelled
        self.deadline = monotonic() + wait_seconds
        self._code: Queue[str] = Queue(maxsize=1)
        self._lock = Lock()
        self._received = False
        super().__init__(("127.0.0.1", 0), CallbackHandler)
        self.port: int = int(self.server_address[1])
        self.host = f"127.0.0.1:{self.port}"

    def server_bind(self) -> None:
        exclusive = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
        if exclusive is not None:
            self.socket.setsockopt(socket.SOL_SOCKET, exclusive, 1)
        # The address is a loopback IP literal. Avoid HTTPServer's reverse DNS lookup.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def accept(self, params: dict[str, list[str]]) -> bool:
        code = params.get("code", [""])[0]
        state = params.get("state", [""])[0]
        if (
            params.keys() != {"code", "state"}
            or not AUTH_VALUE.fullmatch(code)
            or not AUTH_VALUE.fullmatch(state)
            or not compare_digest(self.state, state)
        ):
            return False
        with self._lock:
            if self._received or self.cancelled.is_set() or monotonic() >= self.deadline:
                return False
            self._received = True
            self._code.put_nowait(code)
        return True

    def wait_for_code(self) -> str:
        while not self.cancelled.is_set() and monotonic() < self.deadline:
            try:
                return self._code.get_nowait()
            except Empty:
                self.handle_request()
        if self.cancelled.is_set():
            raise LoginCancelled
        raise TimeoutError
