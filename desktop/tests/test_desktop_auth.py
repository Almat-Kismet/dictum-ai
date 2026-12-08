import base64
import hashlib
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from threading import Event
from unittest.mock import patch
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from dictum_agent.auth import AuthError, AuthService
from dictum_agent.auth_callback import LoginCancelled


class MemoryCredentials:
    token: str | None = None

    def read(self) -> str | None:
        return self.token

    def save(self, token: str) -> bool:
        self.token = token
        return True

    def clear(self, token: str) -> None:
        if self.token == token:
            self.token = None


class DesktopAuthTests(unittest.TestCase):
    def test_loopback_rejects_wrong_state_then_exchanges_code_and_restores(self):
        credentials = MemoryCredentials()
        service = AuthService(credentials=credentials)
        code = "c" * 43
        captured: dict[str, str] = {}

        def complete_in_browser(url: str) -> None:
            browser = urlsplit(url)
            self.assertEqual((browser.netloc, browser.path), ("app.dictum.kz", "/desktop-login"))
            captured.update({name: values[0] for name, values in parse_qs(browser.query).items()})
            for state, expected_status in (("w" * 43, 400), (captured["state"], 200)):
                connection = HTTPConnection("127.0.0.1", int(captured["port"]), timeout=3)
                try:
                    query = urlencode({"code": code, "state": state})
                    connection.request("GET", f"/callback?{query}")
                    result = connection.getresponse()
                    result.read()
                    self.assertEqual(result.status, expected_status)
                    self.assertEqual(result.getheader("Cache-Control"), "no-store")
                finally:
                    connection.close()

        with (
            ThreadPoolExecutor(max_workers=1) as runner,
            patch("dictum_agent.auth.httpx.request") as request,
        ):
            futures = []
            request.return_value = httpx.Response(
                200, json={"access_token": "desktop-session", "token_type": "bearer"}
            )
            result = service.login(
                Event(),
                lambda url: futures.append(runner.submit(complete_in_browser, url)),
                Event().set,
            )
            futures[0].result(timeout=4)
            self.assertTrue(result.signed_in)
            args, kwargs = request.call_args
            self.assertEqual(args, ("POST", "https://api.dictum.kz/auth/desktop/exchange"))
            self.assertEqual(kwargs["json"]["code"], code)
            self.assertEqual(kwargs["json"]["port"], int(captured["port"]))
            digest = hashlib.sha256(kwargs["json"]["code_verifier"].encode()).digest()
            self.assertEqual(
                base64.urlsafe_b64encode(digest).decode()[:-1], captured["code_challenge"]
            )
            self.assertEqual(credentials.token, "desktop-session")

            request.return_value = httpx.Response(
                200, json={"status": "authenticated", "is_temporary_password": False}
            )
            restarted = AuthService(credentials=credentials)
            self.assertTrue(restarted.restore().signed_in)
            self.assertEqual(
                request.call_args.kwargs["headers"], {"Authorization": "Bearer desktop-session"}
            )

            request.side_effect = httpx.ConnectError("Offline")
            with self.assertRaises(AuthError):
                restarted.logout()
            self.assertEqual(credentials.token, "desktop-session")
            request.side_effect = None
            request.return_value = httpx.Response(200, json={"status": "logged_out"})
            self.assertFalse(restarted.logout().signed_in)
            self.assertIsNone(credentials.token)

    def test_cancel_releases_port_without_exchanging(self):
        service = AuthService(credentials=MemoryCredentials())
        cancelled = Event()
        ports = []

        def cancel(url: str) -> None:
            ports.append(int(parse_qs(urlsplit(url).query)["port"][0]))
            cancelled.set()

        with (
            patch("dictum_agent.auth.httpx.request") as request,
            self.assertRaises(LoginCancelled),
        ):
            service.login(cancelled, cancel, Event().set)
        request.assert_not_called()
        connection = HTTPConnection("127.0.0.1", ports[0], timeout=1)
        with self.assertRaises(ConnectionRefusedError):
            connection.connect()

    def test_restore_clears_only_revoked_token(self):
        credentials = MemoryCredentials()
        credentials.save("revoked-session")
        with patch("dictum_agent.auth.httpx.request", return_value=httpx.Response(401)):
            self.assertFalse(AuthService(credentials=credentials).restore().signed_in)
        self.assertIsNone(credentials.token)
