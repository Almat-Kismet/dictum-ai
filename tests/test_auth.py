"""Real ASGI/SQLAlchemy auth tests. SMTP is the only mocked external service."""

import asyncio
import base64
import hashlib
import os
import unittest
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault(
    "JWT_SECRET", "test-only-secret-never-use-in-production-123456789"
)

from fastapi import Depends, FastAPI, HTTPException  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import select, text, update  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402

import auth  # noqa: E402
from templates import templates_router  # noqa: E402
from database import (  # noqa: E402
    AuditLog,
    AuthCode,
    Base,
    DesktopAuthGrant,
    Job,
    LoginAttempt,
    TrustedBrowser,
    User,
    UserSession,
    get_db,
)

PASSWORD = "Temporary1!"
NEW_PASSWORD = "Permanent2&"
REGISTRAR_EMAIL = "almat.kismet@dictum.kz"
ACCOUNT_REGISTRATION = {
    "email": "new@clinic.kz",
    "temporary_password": PASSWORD,
    "first_name": " Айдана ",
    "last_name": " Сәрсенова ",
}
DESKTOP_PORT = 49152
VERIFIER = "v" * 43
PKCE_CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).decode()[:-1]


class AuthTestCase(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.password_hash = auth.get_password_hash(PASSWORD)

    async def asyncSetUp(self):
        self.engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        # SQLite otherwise reuses deleted INTEGER ids, unlike production PostgreSQL sequences.
        AuthCode.__table__.dialect_options["sqlite"]["autoincrement"] = True
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.sessions() as db:
            db.add_all(
                [
                    User(
                        id="doctor",
                        email="doctor@clinic.kz",
                        full_name="Test Doctor",
                        hashed_password=self.password_hash,
                    ),
                    User(
                        id="other",
                        email="other@clinic.kz",
                        full_name="Other Doctor",
                        hashed_password=self.password_hash,
                    ),
                ]
            )
            await db.commit()
        app = FastAPI()
        app.include_router(auth.auth_router)
        app.include_router(templates_router)

        async def db_override():
            async with self.sessions() as db:
                yield db

        app.dependency_overrides[get_db] = db_override

        @app.get("/working-api")
        async def working_api(user: User = Depends(auth.get_current_user)):
            return {"user_id": user.id}

        self.transport = ASGITransport(app=app)
        self.client = AsyncClient(transport=self.transport, base_url="https://api.dictum.kz")
        self.mail = AsyncMock()
        self.mail_patch = patch.object(auth, "send_2fa_email", self.mail)
        self.mail_patch.start()

    async def asyncTearDown(self):
        self.mail_patch.stop()
        await self.client.aclose()
        await self.engine.dispose()

    async def login(self):
        result = await self.client.post(
            "/auth/login", data={"username": "doctor@clinic.kz", "password": PASSWORD}
        )
        self.assertEqual(result.status_code, 200, result.text)
        self.assertNotIn("access_token", result.json())
        return result.json()["pre_auth_token"]

    async def browser_login(
        self, client=None, *, email="doctor@clinic.kz", password=PASSWORD, **form
    ):
        return await (client or self.client).post(
            "/auth/login",
            data={
                "username": email,
                "password": password,
                "remember_browser": "true",
                **form,
            },
        )

    async def remember_browser(self):
        login = await self.browser_login()
        self.assertEqual(login.json()["status"], "2fa_required")
        cookie_name = auth.trusted_browser_cookie_name("doctor")
        self.assertNotIn(cookie_name, self.client.cookies)
        result = await self.verify(login.json()["pre_auth_token"])
        self.assertEqual(result.status_code, 200, result.text)
        self.assertIn(cookie_name, self.client.cookies)
        return result

    async def verify(self, token, code=None, **extra):
        return await self.client.post(
            "/auth/verify-2fa",
            headers={"Authorization": f"Bearer {token}"},
            json={"code": code or self.mail.call_args.args[1], **extra},
        )

    async def sign_in_as_registrar(self):
        async with self.sessions() as db:
            db.add(User(
                id="registrar",
                email=REGISTRAR_EMAIL,
                full_name="Test Registrar",
                hashed_password=self.password_hash,
            ))
            await db.commit()
        login = await self.browser_login(email=REGISTRAR_EMAIL)
        self.assertEqual(login.status_code, 200, login.text)
        verified = await self.verify(login.json()["pre_auth_token"])
        self.assertEqual(verified.status_code, 200, verified.text)

    async def add_session(self, session_id, user_id="doctor", hours_old=0):
        async with self.sessions() as db:
            db.add(
                UserSession(
                    id=session_id,
                    user_id=user_id,
                    ip_address="10.20.30.40",
                    user_agent="Test device",
                    created_at=datetime.utcnow() - timedelta(hours=hours_old),
                )
            )
            await db.commit()

    async def authorize_desktop(self, *, headers=None, **changes):
        body = {
            "port": DESKTOP_PORT,
            "code_challenge": PKCE_CHALLENGE,
            "expected_user_id": "doctor",
            **changes,
        }
        return await self.client.post(
            "/auth/desktop/authorize",
            json=body,
            headers=headers if headers is not None else {"Origin": auth.FRONTEND_URL},
        )

    async def exchange_desktop(self, code, **changes):
        return await self.client.post(
            "/auth/desktop/exchange",
            json={"port": DESKTOP_PORT, "code_verifier": VERIFIER, "code": code, **changes},
        )


class DesktopAuthTests(AuthTestCase):
    async def test_cookie_pkce_one_time_and_separate_logout(self):
        web = await self.verify(await self.login())
        self.assertEqual((await self.authorize_desktop(headers={})).status_code, 403)
        self.assertEqual(
            (await self.authorize_desktop(expected_user_id="other")).status_code, 409
        )
        self.assertEqual((await self.authorize_desktop(code_challenge="invalid")).status_code, 422)
        authorized = await self.authorize_desktop()
        self.assertEqual(authorized.json()["status"], "authorized")
        code = authorized.json()["code"]
        self.assertEqual(
            (await self.exchange_desktop(code, code_verifier="x" * 43)).status_code, 401
        )
        self.assertEqual((await self.exchange_desktop(code, port=DESKTOP_PORT + 1)).status_code, 401)
        response = await self.exchange_desktop(code)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("Set-Cookie", response.headers)
        self.assertEqual((await self.exchange_desktop(code)).status_code, 401)
        token = response.json()["access_token"]
        self.assertNotEqual(token, web.json()["access_token"])
        async with AsyncClient(transport=self.transport, base_url=self.client.base_url) as agent:
            auth_header = {"Authorization": f"Bearer {token}"}
            self.assertEqual(
                (await agent.get("/auth/me", headers=auth_header)).json()["user_id"], "doctor"
            )
            self.assertEqual(
                (await agent.post(
                    "/auth/desktop/authorize",
                    json={
                        "port": DESKTOP_PORT,
                        "code_challenge": PKCE_CHALLENGE,
                        "expected_user_id": "doctor",
                    },
                    headers={**auth_header, "Origin": auth.FRONTEND_URL},
                )).status_code,
                401,
            )
            self.assertEqual((await agent.post("/auth/logout", headers=auth_header)).status_code, 200)
            self.assertEqual((await agent.get("/auth/me", headers=auth_header)).status_code, 401)
        self.assertEqual((await self.client.get("/auth/me")).status_code, 200)

    async def test_replace_only_confirmed_session_during_exchange(self):
        await self.verify(await self.login())
        await self.add_session("other-web-session")
        await self.add_session("foreign", user_id="other")
        for selection in (None, "foreign"):
            limit = (await self.authorize_desktop(kick_session_id=selection)).json()
            self.assertEqual(limit["status"], "session_limit_exceeded")
            current, = [session for session in limit["active_sessions"] if session["is_current"]]
            self.assertEqual(current["client_type"], "web")
        code = (await self.authorize_desktop(kick_session_id="other-web-session")).json()["code"]
        async with self.sessions() as db:
            self.assertIsNotNone(await db.get(UserSession, "other-web-session"))
        self.assertEqual((await self.exchange_desktop(code)).status_code, 200)
        async with self.sessions() as db:
            self.assertIsNone(await db.get(UserSession, "other-web-session"))
            self.assertIsNotNone(await db.get(UserSession, "foreign"))
            stored = await db.scalars(select(UserSession).where(UserSession.user_id == "doctor"))
            self.assertCountEqual([s.client_type for s in stored], ["web", "desktop"])

    async def test_expired_code_and_concurrent_slot_change(self):
        await self.verify(await self.login())
        expired = (await self.authorize_desktop()).json()["code"]
        async with self.sessions() as db:
            await db.execute(
                update(DesktopAuthGrant).values(expires_at=datetime.utcnow() - timedelta(seconds=1))
            )
            await db.commit()
        self.assertEqual((await self.exchange_desktop(expired)).status_code, 401)
        code = (await self.authorize_desktop()).json()["code"]
        await self.add_session("new-web-session")
        self.assertEqual((await self.exchange_desktop(code)).status_code, 409)
        self.assertEqual((await self.exchange_desktop(code)).status_code, 401)

    async def test_temporary_password_and_revoked_browser_are_rejected(self):
        async with self.sessions() as db:
            await db.execute(update(User).where(User.id == "doctor").values(is_temporary_password=True))
            await db.commit()
        await self.verify(await self.login())
        self.assertEqual((await self.authorize_desktop()).status_code, 403)
        changed = await self.client.post(
            "/auth/change-password", json={"old_password": PASSWORD, "new_password": NEW_PASSWORD}
        )
        self.assertEqual(changed.status_code, 200)
        code = (await self.authorize_desktop()).json()["code"]
        await self.client.post("/auth/logout")
        self.assertEqual((await self.exchange_desktop(code)).status_code, 401)


class AccountRegistrationTests(AuthTestCase):
    endpoint = "/auth/admin/accounts"

    async def test_registration_requires_the_exact_login_and_a_full_session(self):
        self.assertEqual(
            (await self.client.post(self.endpoint, json=ACCOUNT_REGISTRATION)).status_code,
            401,
        )
        self.assertEqual(
            (await self.client.post("/auth/register", json=ACCOUNT_REGISTRATION)).status_code,
            404,
        )
        async with self.sessions() as db:
            doctor = await db.get(User, "doctor")
            doctor.role = "superadmin"
            doctor.email = "Almat.Kismet@dictum.kz"
            await db.commit()
        login = await self.browser_login(email="Almat.Kismet@dictum.kz")
        await self.verify(login.json()["pre_auth_token"])
        self.assertFalse((await self.client.get("/auth/me")).json()["can_register_accounts"])
        self.assertEqual(
            (await self.client.post(self.endpoint, json=ACCOUNT_REGISTRATION)).status_code,
            403,
        )

        await self.sign_in_as_registrar()
        async with self.sessions() as db:
            registrar = await db.get(User, "registrar")
            registrar.is_temporary_password = True
            await db.commit()
        self.assertFalse((await self.client.get("/auth/me")).json()["can_register_accounts"])
        self.assertEqual(
            (await self.client.post(self.endpoint, json=ACCOUNT_REGISTRATION)).status_code,
            403,
        )

    async def test_creates_doctor_and_requires_password_change_after_2fa(self):
        await self.sign_in_as_registrar()
        self.assertTrue((await self.client.get("/auth/me")).json()["can_register_accounts"])

        created = await self.client.post(self.endpoint, json=ACCOUNT_REGISTRATION)
        self.assertEqual(created.status_code, 201, created.text)
        user_id = created.json()["user_id"]
        self.assertEqual(created.json(), {"user_id": user_id})
        self.assertEqual((await self.client.get("/auth/me")).json()["user_id"], "registrar")
        duplicate = await self.client.post(self.endpoint, json=ACCOUNT_REGISTRATION)
        self.assertEqual(duplicate.status_code, 409)
        self.assertIn("уже существует", duplicate.json()["detail"])

        async with self.sessions() as db:
            user = await db.get(User, user_id)
            self.assertEqual(user.full_name, "Айдана Сәрсенова")
            self.assertTrue(user.is_active)
            self.assertTrue(user.is_temporary_password)
            self.assertIsNone(user.subscription_expires_at)
            self.assertEqual(user.role, "doctor")
            self.assertNotEqual(user.hashed_password, PASSWORD)
            self.assertTrue(auth.verify_password(PASSWORD, user.hashed_password))
            audit = (await db.scalars(select(AuditLog).where(
                AuditLog.action == "account_created"
            ))).one()
            self.assertEqual(audit.user_id, "registrar")

        await self.client.post("/auth/logout")
        login = await self.browser_login(email=ACCOUNT_REGISTRATION["email"])
        self.assertEqual(login.json()["status"], "2fa_required")
        self.assertEqual(self.mail.call_args.args[0], ACCOUNT_REGISTRATION["email"])
        self.assertEqual((await self.verify(login.json()["pre_auth_token"])).status_code, 200)
        self.assertTrue((await self.client.get("/auth/me")).json()["is_temporary_password"])
        self.assertEqual((await self.client.get("/working-api")).status_code, 403)

        changed = await self.client.post(
            "/auth/change-password",
            json={"old_password": PASSWORD, "new_password": NEW_PASSWORD},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual((await self.client.get("/working-api")).json()["user_id"], user_id)
        self.assertEqual((await self.client.get("/auth/subscription_status")).json()["status"], "expired")

    async def test_invalid_input_does_not_echo_password_or_create_an_account(self):
        await self.sign_in_as_registrar()
        missing_name = ACCOUNT_REGISTRATION.copy()
        del missing_name["first_name"]
        for payload, status in (
            (missing_name, 422),
            ({**ACCOUNT_REGISTRATION, "email": "invalid"}, 422),
            ({**ACCOUNT_REGISTRATION, "last_name": "   "}, 422),
            ({**ACCOUNT_REGISTRATION, "first_name": "A\x00B"}, 422),
            ({**ACCOUNT_REGISTRATION, "temporary_password": "weak"}, 400),
            ({**ACCOUNT_REGISTRATION, "role": "superadmin"}, 422),
        ):
            with self.subTest(status=status):
                response = await self.client.post(self.endpoint, json=payload)
                self.assertEqual(response.status_code, status, response.text)
                self.assertNotIn(payload["temporary_password"], response.text)
        async with self.sessions() as db:
            self.assertIsNone(await db.scalar(select(User).where(
                User.email == ACCOUNT_REGISTRATION["email"]
            )))


class AuthTests(AuthTestCase):
    async def test_me_returns_the_current_account_and_utc_expiration(self):
        expiration = datetime(2026, 11, 29, 21, 15)
        async with self.sessions() as db:
            user = await db.get(User, "doctor")
            user.subscription_expires_at = expiration
            await db.commit()

        await self.verify(await self.login())
        self.assertEqual((await self.client.get("/auth/me")).json(), {
            "status": "authenticated",
            "user_id": "doctor",
            "is_temporary_password": False,
            "email": "doctor@clinic.kz",
            "can_register_accounts": False,
            "subscription_expires_at": "2026-11-29T21:15:00+00:00",
        })

        login = await self.browser_login(email="other@clinic.kz")
        await self.verify(login.json()["pre_auth_token"])
        profile = (await self.client.get("/auth/me")).json()
        self.assertEqual(profile["email"], "other@clinic.kz")
        self.assertIsNone(profile["subscription_expires_at"])

    async def test_delete_account_checks_displayed_user_and_anonymizes_only_that_account(self):
        self.assertEqual((await self.client.delete("/auth/me")).status_code, 401)
        verified = await self.remember_browser()
        await self.add_session("second-device")
        await self.add_session("other-session", user_id="other")
        async with self.sessions() as db:
            user = await db.get(User, "doctor")
            user.phone_number = "123456"
            user.specialization = "Test specialty"
            db.add_all([
                Job(job_id="own", user_id="doctor", status="done", encrypted_result=b"report"),
                Job(job_id="other", user_id="other", status="done", encrypted_result=b"other"),
            ])
            await db.commit()

        response = await self.client.delete("/auth/me", headers={"X-Expected-User-Id": "other"})
        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual((await self.client.get("/auth/me")).json()["user_id"], "doctor")

        response = await self.client.delete("/auth/me", headers={"X-Expected-User-Id": "doctor"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {"status": "account_deleted"})
        self.assertNotIn("access_token", self.client.cookies)
        self.assertNotIn(auth.trusted_browser_cookie_name("doctor"), self.client.cookies)
        bearer = {"Authorization": f"Bearer {verified.json()['access_token']}"}
        self.assertEqual((await self.client.get("/auth/me", headers=bearer)).status_code, 401)

        async with self.sessions() as db:
            user = await db.get(User, "doctor")
            self.assertFalse(user.is_active)
            self.assertTrue(user.email.endswith("@deleted.dictum.kz"))
            self.assertEqual(user.full_name, "Удаленный пользователь")
            self.assertIsNone(user.phone_number)
            self.assertIsNone(user.specialization)
            self.assertTrue((await db.get(User, "other")).is_active)
            own = await db.get(Job, "own")
            self.assertEqual(own.status, "anonymized")
            self.assertIsNone(own.encrypted_result)
            self.assertEqual((await db.get(Job, "other")).encrypted_result, b"other")
            self.assertEqual((await db.scalars(select(UserSession.id))).all(), ["other-session"])
            self.assertEqual((await db.scalars(select(TrustedBrowser))).all(), [])
            deleted = select(AuditLog.user_id).where(AuditLog.action == "account_deleted")
            self.assertEqual((await db.scalars(deleted)).all(), ["doctor"])

    async def test_legacy_account_deletion_does_not_require_a_header(self):
        await self.verify(await self.login())
        response = await self.client.delete("/auth/me")
        self.assertEqual(response.json(), {"status": "account_deleted"})

    async def test_trusted_browser_requires_password_and_remembers_after_logout(self):
        verified = await self.remember_browser()
        name = auth.trusted_browser_cookie_name("doctor")
        browser_cookie = next(
            value
            for value in verified.headers.get_list("set-cookie")
            if value.startswith(name + "=")
        )
        for attribute in ("HttpOnly", "Secure", "SameSite=lax", "Max-Age=2592000"):
            self.assertIn(attribute, browser_cookie)
        self.assertNotIn("Domain=", browser_cookie)
        await self.client.post("/auth/logout")
        self.assertEqual((await self.client.get("/auth/me")).status_code, 401)
        self.mail.reset_mock()
        self.assertEqual((await self.browser_login(password="wrong")).status_code, 401)
        result = await self.browser_login()
        self.assertIn("access_token", result.json())
        self.assertEqual((await self.client.get("/working-api")).status_code, 200)
        self.mail.assert_not_called()
        async with self.sessions() as db:
            browser = await db.scalar(select(TrustedBrowser))
            self.assertEqual(
                browser.token_digest, auth.digest_token(self.client.cookies[name])
            )
            self.assertIsNone(await db.scalar(select(LoginAttempt)))
            actions = (await db.scalars(select(AuditLog.action))).all()
            self.assertEqual(actions.count("login_success"), 2)
            self.assertEqual(actions.count("tos_accepted_v1.0"), 1)

    async def test_trust_is_isolated_by_account_and_browser_profile(self):
        await self.remember_browser()
        name = auth.trusted_browser_cookie_name("doctor")
        token = self.client.cookies[name]
        other_name = auth.trusted_browser_cookie_name("other")
        self.client.cookies.set(other_name, token, domain="api.dictum.kz")
        other = await self.browser_login(email="other@clinic.kz")
        self.assertEqual(other.json()["status"], "2fa_required")
        async with AsyncClient(
            transport=self.transport,
            base_url=str(self.client.base_url),
            headers={"User-Agent": self.client.headers["User-Agent"]},
        ) as other_browser:
            result = await self.browser_login(other_browser)
            self.assertEqual(result.json()["status"], "2fa_required")

    async def test_existing_clients_still_require_a_code_with_a_trusted_cookie(self):
        await self.remember_browser()
        await self.client.post("/auth/logout")
        await self.login()

    async def test_resending_code_preserves_browser_enrollment(self):
        result = await self.browser_login()
        async with self.sessions() as db:
            await db.execute(
                update(AuthCode).values(
                    expires_at=datetime.utcnow() + timedelta(minutes=3)
                )
            )
            await db.commit()
        response = await self.client.post(
            "/auth/resend-2fa",
            headers={"Authorization": f"Bearer {result.json()['pre_auth_token']}"},
        )
        await self.verify(response.json()["pre_auth_token"])
        self.assertIn(auth.trusted_browser_cookie_name("doctor"), self.client.cookies)

    async def test_challenge_at_session_limit_does_not_enroll_browser(self):
        await self.add_session("first")
        await self.add_session("second")
        result = await self.browser_login()
        token = result.json()["pre_auth_token"]
        result = await self.verify(token)
        self.assertEqual(result.json()["status"], "session_limit_exceeded")
        async with self.sessions() as db:
            self.assertIsNone(await db.scalar(select(TrustedBrowser)))
        result = await self.verify(token, kick_session_id="first")
        self.assertIn("access_token", result.json())
        self.assertIn(auth.trusted_browser_cookie_name("doctor"), self.client.cookies)

    async def test_trust_expires_at_thirty_days_and_only_login_extends_it(self):
        await self.remember_browser()
        await self.client.post("/auth/logout")
        now = datetime.utcnow()

        async def set_last_login(age):
            async with self.sessions() as db:
                await db.execute(update(TrustedBrowser).values(last_login_at=now - age))
                await db.commit()

        age = timedelta(days=30, seconds=-1)
        await set_last_login(age)
        with patch.object(auth, "datetime", wraps=datetime) as clock:
            clock.utcnow.return_value = now
            await self.client.get("/auth/me")
            await self.browser_login(password="wrong")
            async with self.sessions() as db:
                self.assertEqual(
                    await db.scalar(select(TrustedBrowser.last_login_at)), now - age
                )
            self.assertIn("access_token", (await self.browser_login()).json())
            async with self.sessions() as db:
                self.assertEqual(await db.scalar(select(TrustedBrowser.last_login_at)), now)

            await set_last_login(timedelta(days=30))
            result = await self.browser_login()
            self.assertEqual(result.json()["status"], "2fa_required")
            old_token = self.client.cookies[auth.trusted_browser_cookie_name("doctor")]
            result = await self.verify(result.json()["pre_auth_token"])
            self.assertIn("access_token", result.json())
            self.assertNotEqual(
                self.client.cookies[auth.trusted_browser_cookie_name("doctor")], old_token
            )

    async def test_trusted_login_limit_requires_current_trust_and_owned_session(self):
        await self.remember_browser()
        await self.client.post("/auth/logout")
        await self.add_session("first")
        await self.add_session("second")
        await self.add_session("foreign", "other")
        self.mail.reset_mock()
        for selection in ({}, {"kick_session_id": "foreign"}):
            result = await self.browser_login(**selection)
            self.assertEqual(result.json()["status"], "session_limit_exceeded")
            self.assertEqual(
                {session["id"] for session in result.json()["active_sessions"]},
                {"first", "second"},
            )
            self.assertNotIn("set-cookie", result.headers)
        self.mail.assert_not_called()
        result = await self.browser_login(kick_session_id="first")
        self.assertIn("access_token", result.json())
        async with self.sessions() as db:
            self.assertIsNone(await db.get(UserSession, "first"))
            self.assertIsNotNone(await db.get(UserSession, "foreign"))
            await db.execute(
                update(TrustedBrowser).values(
                    last_login_at=datetime.utcnow() - timedelta(days=31)
                )
            )
            await db.commit()
        result = await self.browser_login(kick_session_id="second")
        self.assertEqual(result.json()["status"], "2fa_required")
        async with self.sessions() as db:
            self.assertIsNotNone(await db.get(UserSession, "second"))

    async def test_password_change_revokes_all_trusted_browsers(self):
        await self.remember_browser()
        name = auth.trusted_browser_cookie_name("doctor")
        original_token = self.client.cookies[name]
        self.client.cookies.delete(name)
        await self.remember_browser()
        response = await self.client.post(
            "/auth/change-password",
            json={"old_password": PASSWORD, "new_password": NEW_PASSWORD},
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(name, self.client.cookies)
        async with self.sessions() as db:
            self.assertEqual((await db.scalars(select(TrustedBrowser))).all(), [])
        self.client.cookies.set(name, original_token, domain="api.dictum.kz")
        self.assertEqual(
            (await self.browser_login(password=NEW_PASSWORD)).json()["status"],
            "2fa_required",
        )

    async def test_login_2fa_cookie_me_and_logout(self):
        token = await self.login()
        self.assertEqual((await self.client.get("/auth/me")).status_code, 401)
        result = await self.verify(token)
        self.assertEqual(result.status_code, 200, result.text)
        cookie = result.headers["set-cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertIn("Secure", cookie)
        self.assertIn("SameSite=lax", cookie)
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertEqual(
            (await self.client.get("/auth/me")).json()["user_id"], "doctor"
        )
        self.assertEqual((await self.client.get("/working-api")).status_code, 200)
        self.assertEqual((await self.client.post("/auth/logout")).status_code, 200)
        self.assertEqual((await self.client.get("/auth/me")).status_code, 401)
        async with self.sessions() as db:
            actions = (await db.execute(select(AuditLog.action))).scalars().all()
            self.assertCountEqual(
                actions,
                [
                    "login_success",
                    "tos_accepted_v1.0",
                    "privacy_policy_accepted_v1.0",
                    "logout",
                ],
            )

    async def test_wrong_password_and_unknown_user(self):
        for email in ("doctor@clinic.kz", "missing@clinic.kz"):
            result = await self.client.post(
                "/auth/login", data={"username": email, "password": "wrong"}
            )
            self.assertEqual(result.status_code, 401)
        self.mail.assert_not_called()

    async def test_fifth_password_failure_locks_account(self):
        for i in range(5):
            result = await self.client.post(
                "/auth/login",
                data={"username": "doctor@clinic.kz", "password": "wrong"},
            )
            self.assertEqual(result.status_code, 401 if i < 4 else 423)
        result = await self.client.post(
            "/auth/login", data={"username": "doctor@clinic.kz", "password": PASSWORD}
        )
        self.assertEqual(result.status_code, 423)

    async def test_wrong_code_and_lockout(self):
        token = await self.login()
        for i in range(5):
            result = await self.verify(token, "not-a-code")
            self.assertEqual(result.status_code, 400 if i < 4 else 423)
        self.assertEqual((await self.verify(token)).status_code, 423)

    async def test_lockout_expires(self):
        async with self.sessions() as db:
            db.add(
                LoginAttempt(
                    user_id="doctor",
                    attempts=5,
                    locked_until=datetime.utcnow() - timedelta(seconds=1),
                )
            )
            await db.commit()
        token = await self.login()
        self.assertEqual((await self.verify(token)).status_code, 200)

    async def test_leading_zero_code(self):
        with patch.object(auth, "generate_2fa_code", return_value="001234"):
            token = await self.login()
        self.assertEqual((await self.verify(token, "001234")).status_code, 200)

    async def test_expired_code_and_token(self):
        token = await self.login()
        async with self.sessions() as db:
            await db.execute(
                update(AuthCode).values(
                    expires_at=datetime.utcnow() - timedelta(seconds=1)
                )
            )
            await db.commit()
        self.assertEqual((await self.verify(token)).status_code, 401)
        expired = auth.create_access_token(
            {"sub": "doctor", "status": "awaiting_2fa", "challenge_id": 1},
            timedelta(seconds=-5),
        )
        self.assertEqual((await self.verify(expired)).status_code, 401)

    async def test_cannot_replay_code_or_use_preauth_on_working_api(self):
        token = await self.login()
        response = await self.client.get(
            "/working-api", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual((await self.verify(token)).status_code, 200)
        self.assertEqual((await self.verify(token)).status_code, 401)

    async def test_session_limit_and_selected_replacement(self):
        await self.add_session("first")
        await self.add_session("second")
        token = await self.login()
        result = await self.verify(token)
        self.assertEqual(result.json()["status"], "session_limit_exceeded")
        self.assertEqual(len(result.json()["active_sessions"]), 2)
        self.assertNotIn("set-cookie", result.headers)
        self.assertEqual(
            (await self.verify(token, kick_session_id="first")).status_code, 200
        )
        async with self.sessions() as db:
            ids = (
                (
                    await db.execute(
                        select(UserSession.id).where(UserSession.user_id == "doctor")
                    )
                )
                .scalars()
                .all()
            )
            self.assertEqual(len(ids), 2)
            self.assertNotIn("first", ids)
            self.assertIn("second", ids)

    async def test_cannot_terminate_another_users_session(self):
        await self.add_session("foreign", "other")
        token = await self.login()
        self.assertEqual(
            (await self.verify(token, kick_session_id="foreign")).status_code, 200
        )
        async with self.sessions() as db:
            self.assertIsNotNone(await db.get(UserSession, "foreign"))

    async def test_invalid_code_cannot_terminate_session(self):
        await self.add_session("first")
        token = await self.login()
        self.assertEqual(
            (await self.verify(token, "wrong", kick_session_id="first")).status_code,
            400,
        )
        async with self.sessions() as db:
            self.assertIsNotNone(await db.get(UserSession, "first"))

    async def test_expired_sessions_do_not_use_device_limit(self):
        await self.add_session("old1", hours_old=13)
        await self.add_session("old2", hours_old=13)
        token = await self.login()
        self.assertIn("access_token", (await self.verify(token)).json())

    async def test_inactive_user_cannot_login_or_verify(self):
        token = await self.login()
        async with self.sessions() as db:
            await db.execute(
                update(User).where(User.id == "doctor").values(is_active=False)
            )
            await db.commit()
        self.assertEqual((await self.verify(token)).status_code, 401)
        response = await self.client.post(
            "/auth/login", data={"username": "doctor@clinic.kz", "password": PASSWORD}
        )
        self.assertEqual(response.status_code, 401)

    async def test_temporary_password_is_enforced_on_server(self):
        async with self.sessions() as db:
            await db.execute(
                update(User)
                .where(User.id == "doctor")
                .values(is_temporary_password=True)
            )
            await db.commit()
        token = await self.login()
        await self.verify(token)
        self.assertTrue(
            (await self.client.get("/auth/me")).json()["is_temporary_password"]
        )
        self.assertEqual((await self.client.get("/working-api")).status_code, 403)
        result = await self.client.post(
            "/auth/change-password",
            json={"old_password": PASSWORD, "new_password": NEW_PASSWORD},
        )
        self.assertEqual(result.status_code, 200, result.text)
        self.assertFalse(
            (await self.client.get("/auth/me")).json()["is_temporary_password"]
        )
        self.assertEqual((await self.client.get("/working-api")).status_code, 200)

    async def test_password_validation_and_revocation(self):
        token = await self.login()
        await self.verify(token)
        for old, new in [
            ("wrong", NEW_PASSWORD),
            (PASSWORD, "weak"),
            (PASSWORD, PASSWORD),
            (PASSWORD, "a" * 73 + "A1!"),
        ]:
            result = await self.client.post(
                "/auth/change-password", json={"old_password": old, "new_password": new}
            )
            self.assertIn(result.status_code, (400, 422))
        await self.add_session("other-device")
        result = await self.client.post(
            "/auth/change-password",
            json={"old_password": PASSWORD, "new_password": NEW_PASSWORD},
        )
        self.assertEqual(result.status_code, 200)
        async with self.sessions() as db:
            self.assertIsNone(await db.get(UserSession, "other-device"))
            self.assertTrue(
                auth.verify_password(
                    NEW_PASSWORD, (await db.get(User, "doctor")).hashed_password
                )
            )

    async def test_resend_rotates_challenge_and_limits_frequency(self):
        token = await self.login()
        headers = {"Authorization": f"Bearer {token}"}
        response = await self.client.post("/auth/resend-2fa", headers=headers)
        self.assertEqual(response.status_code, 429)
        self.assertGreater(int(response.headers["retry-after"]), 0)
        async with self.sessions() as db:
            await db.execute(
                update(AuthCode).values(
                    expires_at=datetime.utcnow() + timedelta(minutes=3)
                )
            )
            await db.commit()
        response = await self.client.post("/auth/resend-2fa", headers=headers)
        self.assertEqual(response.status_code, 200, response.text)
        new_token = response.json()["pre_auth_token"]
        self.assertNotEqual(token, new_token)
        self.assertEqual((await self.verify(token)).status_code, 401)
        self.assertEqual((await self.verify(new_token)).status_code, 200)

    async def test_smtp_failure_does_not_create_challenge(self):
        self.mail.side_effect = HTTPException(503, "Email unavailable")
        response = await self.client.post(
            "/auth/login", data={"username": "doctor@clinic.kz", "password": PASSWORD}
        )
        self.assertEqual(response.status_code, 503)
        async with self.sessions() as db:
            self.assertEqual((await db.execute(select(AuthCode))).scalars().all(), [])

    async def test_cookie_development_settings_and_origin_guard(self):
        with (
            patch.object(auth, "COOKIE_DOMAIN", None),
            patch.object(auth, "COOKIE_SECURE", False),
        ):
            token = await self.login()
            result = await self.verify(token)
            self.assertNotIn("Domain=", result.headers["set-cookie"])
            self.assertNotIn("Secure", result.headers["set-cookie"])
        result = await self.client.post(
            "/auth/logout", headers={"Origin": "https://untrusted.example"}
        )
        self.assertEqual(result.status_code, 403)
        self.assertEqual((await self.client.get("/auth/me")).status_code, 200)


@unittest.skipUnless(
    os.getenv("TEST_POSTGRES_URL"), "Set TEST_POSTGRES_URL to test PostgreSQL row locks"
)
class PostgresConcurrencyTests(AuthTestCase):
    """Optional integration suite in a new disposable schema, never public."""

    async def asyncSetUp(self):
        import uuid

        self.schema = "auth_test_" + uuid.uuid4().hex
        self.admin_engine = create_async_engine(os.environ["TEST_POSTGRES_URL"])
        async with self.admin_engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
        # Parent creates its isolated app/fixtures; replace its empty SQLite database.
        await super().asyncSetUp()
        await self.engine.dispose()
        self.engine = create_async_engine(
            os.environ["TEST_POSTGRES_URL"],
            connect_args={"server_settings": {"search_path": self.schema}},
        )
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with self.sessions() as db:
            db.add_all(
                [
                    User(
                        id="doctor",
                        email="doctor@clinic.kz",
                        full_name="Test",
                        hashed_password=self.password_hash,
                    ),
                    User(
                        id="other",
                        email="other@clinic.kz",
                        full_name="Other",
                        hashed_password=self.password_hash,
                    ),
                ]
            )
            await db.commit()

    async def asyncTearDown(self):
        await super().asyncTearDown()
        async with self.admin_engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.admin_engine.dispose()

    async def test_parallel_verification_consumes_code_once(self):
        token = await self.login()
        results = await asyncio.gather(self.verify(token), self.verify(token))
        self.assertCountEqual([r.status_code for r in results], [200, 401])

    async def test_parallel_registration_creates_one_account(self):
        await self.sign_in_as_registrar()
        responses = await asyncio.gather(*(
            self.client.post("/auth/admin/accounts", json=ACCOUNT_REGISTRATION)
            for _ in range(2)
        ))
        self.assertCountEqual([response.status_code for response in responses], [201, 409])

    async def test_parallel_trusted_logins_cannot_exceed_session_limit(self):
        await self.remember_browser()
        results = await asyncio.gather(self.browser_login(), self.browser_login())
        self.assertCountEqual(
            [result.json().get("status", "success") for result in results],
            ["success", "session_limit_exceeded"],
        )
        async with self.sessions() as db:
            sessions = (await db.scalars(select(UserSession))).all()
            self.assertEqual(len(sessions), auth.MAX_ACTIVE_SESSIONS)

    async def test_parallel_desktop_exchange_uses_only_one_slot(self):
        await self.verify(await self.login())
        first = (await self.authorize_desktop()).json()["code"]
        second = (await self.authorize_desktop()).json()["code"]
        results = await asyncio.gather(
            self.exchange_desktop(first),
            self.exchange_desktop(first),
            self.exchange_desktop(second),
        )
        self.assertEqual([result.status_code for result in results].count(200), 1)
        self.assertTrue(all(result.status_code in {200, 401, 409} for result in results))
        async with self.sessions() as db:
            sessions = (await db.scalars(select(UserSession))).all()
            self.assertCountEqual([session.client_type for session in sessions], ["web", "desktop"])
