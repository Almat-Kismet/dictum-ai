"""Real ASGI/SQLAlchemy auth tests. SMTP is the only mocked external service."""

import asyncio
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
from database import AuditLog, AuthCode, Base, LoginAttempt, User, UserSession, get_db  # noqa: E402

PASSWORD = "Temporary1!"
NEW_PASSWORD = "Permanent2&"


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

        self.client = AsyncClient(
            transport=ASGITransport(app=app), base_url="https://api.dictum.kz"
        )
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

    async def verify(self, token, code=None, **extra):
        return await self.client.post(
            "/auth/verify-2fa",
            headers={"Authorization": f"Bearer {token}"},
            json={"code": code or self.mail.call_args.args[1], **extra},
        )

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


class AuthTests(AuthTestCase):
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
