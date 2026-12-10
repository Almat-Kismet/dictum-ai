"""Desktop API and platform credential storage, called from background workers."""

import base64
import hashlib
import logging
import os
import re
import secrets
import sys
from collections.abc import Callable
from dataclasses import dataclass
from threading import Event
from typing import Protocol
from urllib.parse import quote, urlencode, urlsplit

import httpx

from dictum_agent.auth_callback import BROWSER_TIMEOUT_SECONDS, CallbackServer, LoginCancelled
from dictum_agent.consultations import (
    Consultation,
    ConsultationResult,
    parse_consultation_result,
    parse_history,
)

logger = logging.getLogger(__name__)
BEARER_TOKEN = re.compile(r"[A-Za-z0-9._~-]{1,2048}")


class AuthError(Exception):
    pass


class SessionExpired(AuthError):
    pass


@dataclass(frozen=True)
class AuthConfig:
    web_url: str = "https://app.dictum.kz"
    api_url: str = "https://api.dictum.kz"

    def __post_init__(self) -> None:
        for url in (self.web_url, self.api_url):
            parsed = urlsplit(url)
            local = parsed.hostname in {"127.0.0.1", "::1", "localhost"}
            if (
                not parsed.hostname
                or parsed.username is not None
                or parsed.password is not None
                or parsed.query
                or parsed.fragment
                or (parsed.scheme != "https" and not (parsed.scheme == "http" and local))
            ):
                raise ValueError("Invalid Dictum URL")


class Credentials(Protocol):
    def read(self) -> str | None: ...

    def save(self, token: str) -> bool: ...

    def clear(self, token: str) -> None: ...


class SystemCredentials:
    def __init__(self, api_url: str) -> None:
        self._service = "Dictum AI Agent"
        self._account = api_url

    @staticmethod
    def _backend():
        # Select the OS backend explicitly. Never store credentials in a fallback file.
        if sys.platform == "win32":
            from keyring.backends.Windows import WinVaultKeyring

            return WinVaultKeyring()
        if sys.platform == "darwin":
            from keyring.backends.macOS import Keyring

            return Keyring()
        raise RuntimeError("System credential store unavailable")

    def read(self) -> str | None:
        try:
            return self._backend().get_password(self._service, self._account)
        except Exception as error:  # noqa: BLE001 - native backends raise platform-specific errors
            logger.warning("Cannot read system credentials (%s)", type(error).__name__)
            return None

    def save(self, token: str) -> bool:
        try:
            self._backend().set_password(self._service, self._account, token)
        except Exception as error:  # noqa: BLE001 - native backends raise platform-specific errors
            logger.warning("Cannot save system credentials (%s)", type(error).__name__)
            return False
        return True

    def clear(self, token: str) -> None:
        try:
            backend = self._backend()
            if backend.get_password(self._service, self._account) == token:
                backend.delete_password(self._service, self._account)
        except Exception as error:  # noqa: BLE001 - native backends raise platform-specific errors
            logger.warning("Cannot delete system credentials (%s)", type(error).__name__)


@dataclass(frozen=True)
class AuthResult:
    signed_in: bool = False
    message: str = ""


class AuthService:
    """Keeps the agent token away from UI state and Qt settings."""

    def __init__(self, config: AuthConfig | None = None, credentials: Credentials | None = None):
        self._config = config
        self._credentials = credentials
        self._token: str | None = None

    @property
    def config(self) -> AuthConfig:
        if self._config is None:
            try:
                self._config = AuthConfig(
                    web_url=os.getenv("DICTUM_AGENT_WEB_URL", AuthConfig.web_url).rstrip("/"),
                    api_url=os.getenv("DICTUM_AGENT_API_URL", AuthConfig.api_url).rstrip("/"),
                )
            except ValueError:
                raise AuthError("Проверьте адреса сайта и API в настройках запуска.") from None
        return self._config

    @property
    def credentials(self) -> Credentials:
        if self._credentials is None:
            self._credentials = SystemCredentials(self.config.api_url)
        return self._credentials

    def restore(self) -> AuthResult:
        token = self.credentials.read()
        if not token:
            return AuthResult()
        if not BEARER_TOKEN.fullmatch(token):
            self.credentials.clear(token)
            return AuthResult(message="Войдите в аккаунт заново.")
        response = self._request("GET", "/auth/me", token=token)
        if response.status_code == 401:
            self.credentials.clear(token)
            return AuthResult(message="Сессия истекла. Войдите заново.")
        data = self._json_success(response)
        if data.get("is_temporary_password") is True:
            self.credentials.clear(token)
            return AuthResult(message="Войдите через браузер и смените временный пароль.")
        if data.get("status") != "authenticated" or data.get("is_temporary_password") is not False:
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.")
        self._token = token
        return AuthResult(signed_in=True)

    def login(
        self,
        cancelled: Event,
        open_browser: Callable[[str], None],
        exchanging: Callable[[], None],
    ) -> AuthResult:
        root = self.config.web_url
        verifier = secrets.token_urlsafe(32)
        state = secrets.token_urlsafe(32)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        try:
            with CallbackServer(state, cancelled, BROWSER_TIMEOUT_SECONDS) as listener:
                port = listener.port
                query = urlencode(
                    {
                        "port": port,
                        "code_challenge": challenge.rstrip(b"=").decode(),
                        "state": state,
                    }
                )
                open_browser(f"{root}/desktop-login?{query}")
                code = listener.wait_for_code()
        except TimeoutError:
            raise AuthError("Время ожидания истекло. Начните вход заново.") from None
        except OSError:
            raise AuthError("Не удалось запустить обработчик входа. Попробуйте ещё раз.") from None
        if cancelled.is_set():
            raise LoginCancelled
        exchanging()
        response = self._request(
            "POST",
            "/auth/desktop/exchange",
            body={"code": code, "code_verifier": verifier, "port": port},
        )
        if response.status_code == 409:
            raise AuthError("Список сессий изменился. Начните вход заново.")
        if response.status_code in {401, 403}:
            raise AuthError("Подтверждение входа истекло. Начните вход заново.")
        data = self._json_success(response)
        token = data.get("access_token")
        if (
            not isinstance(token, str)
            or not BEARER_TOKEN.fullmatch(token)
            or data.get("token_type") != "bearer"
        ):
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.")
        if cancelled.is_set():
            try:
                self._request("POST", "/auth/logout", token=token)
            except AuthError:
                logger.warning("Cannot revoke session after cancelling sign-in")
            raise LoginCancelled
        self._token = token
        if self.credentials.save(token):
            return AuthResult(signed_in=True)
        return AuthResult(True, "Вход действует до закрытия приложения.")

    def logout(self) -> AuthResult:
        token = self._token
        if token is None:
            return AuthResult()
        response = self._request("POST", "/auth/logout", token=token)
        if (
            response.status_code != 401
            and self._json_success(response).get("status") != "logged_out"
        ):
            raise AuthError("Не удалось подтвердить выход. Попробуйте ещё раз.")
        self._token = None
        self.credentials.clear(token)
        return AuthResult()

    def history(self) -> tuple[Consultation, ...]:
        response = self._get_for_session("/jobs/history")
        try:
            return parse_history(self._response_json(response))
        except ValueError:
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.") from None

    def consultation(self, job_id: str) -> ConsultationResult:
        response = self._get_for_session(f"/status/{quote(job_id, safe='')}")
        if response.status_code in {403, 404, 410}:
            return ConsultationResult("unavailable")
        try:
            return parse_consultation_result(self._json_success(response))
        except ValueError:
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.") from None

    def _get_for_session(self, path: str) -> httpx.Response:
        token = self._token
        if token is None:
            raise SessionExpired("Сессия истекла. Войдите заново.")
        response = self._request("GET", path, token=token)
        if response.status_code == 401:
            self._token = None
            self.credentials.clear(token)
            raise SessionExpired("Сессия истекла. Войдите заново.")
        return response

    def _request(
        self, method: str, path: str, *, token: str | None = None, body: dict | None = None
    ) -> httpx.Response:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            return httpx.request(
                method,
                f"{self.config.api_url}{path}",
                headers=headers,
                json=body,
                timeout=10.0,
                follow_redirects=False,
            )
        except (httpx.RequestError, httpx.InvalidURL):
            raise AuthError("Не удалось связаться с сервером. Проверьте подключение.") from None

    @staticmethod
    def _response_json(response: httpx.Response) -> object:
        if not response.is_success:
            raise AuthError("Сервис временно недоступен. Попробуйте ещё раз.")
        try:
            return response.json()
        except ValueError:
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.") from None

    @classmethod
    def _json_success(cls, response: httpx.Response) -> dict:
        data = cls._response_json(response)
        if not isinstance(data, dict):
            raise AuthError("Сервер вернул некорректный ответ. Попробуйте ещё раз.")
        return data
