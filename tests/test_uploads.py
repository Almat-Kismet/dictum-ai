"""Audio ingestion tests without AI calls or a production database."""
import asyncio
import os
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional
from unittest.mock import AsyncMock, patch

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("JWT_SECRET", "test-only-secret-never-use-in-production-123456789")

from fastapi import Depends, FastAPI, File, Form, Header, UploadFile, Request
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.datastructures import UploadFile as StarletteUploadFile
from database import AuditLog, Base, Job, Token, User
from uploads import accept_upload


class UploadTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with self.sessions() as db:
            db.add(User(id="doctor", email="test@example.com", full_name="Test", hashed_password="unused",
                        subscription_expires_at=datetime.utcnow() + timedelta(days=1)))
            db.add(User(id="other", email="other@example.com", full_name="Other", hashed_password="unused",
                        subscription_expires_at=datetime.utcnow() + timedelta(days=1)))
            await db.commit()
        self.worker = AsyncMock()
        self.files = []
        app = FastAPI()

        async def session():
            async with self.sessions() as db:
                yield db

        @app.post("/upload")
        async def upload(request: Request, file: UploadFile = File(...), patient_consent: bool = Form(...),
                         user_instruction: str = Form(""), x_upload_token: str = Header(...),
                         x_request_id: Optional[uuid.UUID] = Header(None), x_user: str = Header("doctor"),
                         db: AsyncSession = Depends(session)):
            user = await db.get(User, x_user)
            return await accept_upload(request, file, user_instruction, patient_consent,
                                       x_upload_token, x_request_id, user, db, self.worker)
        self.client = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")

    async def asyncTearDown(self):
        await asyncio.sleep(0)
        for call in self.worker.call_args_list:
            Path(call.args[1]).unlink(missing_ok=True)
        await self.client.aclose()
        await self.engine.dispose()

    async def token(self, age=0):
        token = str(uuid.uuid4())
        async with self.sessions() as db:
            db.add(Token(token=token, created_at=datetime.utcnow() - timedelta(minutes=age)))
            await db.commit()
        return token

    async def upload(self, token=None, request_id=None, consent=True, content=b"audio", mime="audio/webm;codecs=opus", user="doctor"):
        return await self.client.post("/upload", headers={"x-upload-token": token or await self.token(),
            "x-request-id": request_id or str(uuid.uuid4()), "x-user": user},
            files={"file": ("audio.webm", content, mime)}, data={"patient_consent": str(consent).lower(), "user_instruction": "Test"})

    async def test_retry_returns_same_job_with_consumed_token_and_one_audit_pair(self):
        token, request_id = await self.token(), str(uuid.uuid4())
        first = await self.upload(token, request_id)
        second = await self.upload(token, request_id)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(first.json(), second.json())
        await asyncio.sleep(0)
        self.worker.assert_awaited_once()
        self.assertTrue(self.worker.call_args.args[1].endswith(".webm"))
        async with self.sessions() as db:
            self.assertEqual(len((await db.scalars(select(Job))).all()), 1)
            self.assertEqual((await db.scalars(select(AuditLog.action))).all(), ["audio_upload_started", "patient_consent_confirmed"])
            self.assertIsNone(await db.get(Token, token))

    async def test_request_id_is_scoped_to_account(self):
        request_id = str(uuid.uuid4())
        first = await self.upload(request_id=request_id)
        second = await self.upload(request_id=request_id, user="other")
        self.assertNotEqual(first.json()["job_id"], second.json()["job_id"])

    async def test_invalid_audio_consent_size_and_expired_token_create_no_jobs(self):
        for kwargs, code in [({"consent": False}, 400), ({"content": b""}, 400),
                             ({"mime": "text/plain"}, 415), ({"token": await self.token(6)}, 403)]:
            response = await self.upload(**kwargs)
            self.assertEqual(response.status_code, code, response.text)
        with tempfile.TemporaryDirectory() as directory, patch("uploads.tempfile.tempdir", directory), patch("uploads.MAX_AUDIO_BYTES", 5):
            response = await self.upload(content=b"too large")
            self.assertEqual(response.status_code, 413)
            self.assertEqual(list(Path(directory).iterdir()), [])
        async with self.sessions() as db:
            self.assertEqual((await db.scalars(select(Job))).all(), [])
            self.assertEqual((await db.scalars(select(AuditLog))).all(), [])

    async def test_validation_does_not_consume_upload_token(self):
        token = await self.token()
        response = await self.upload(token=token, consent=False)
        self.assertEqual(response.status_code, 400)
        response = await self.upload(token=token)
        self.assertEqual(response.status_code, 200, response.text)

    async def test_deactivation_while_reading_audio_does_not_create_a_job(self):
        token = await self.token()
        read = StarletteUploadFile.read

        async def deactivate_then_read(file, size=-1):
            async with self.sessions() as db:
                await db.execute(update(User).where(User.id == "doctor").values(is_active=False))
                await db.commit()
            return await read(file, size)

        with tempfile.TemporaryDirectory() as directory, \
             patch("uploads.tempfile.tempdir", directory), \
             patch.object(StarletteUploadFile, "read", deactivate_then_read):
            response = await self.upload(token=token)
            self.assertEqual(response.status_code, 401, response.text)
            self.assertEqual(list(Path(directory).iterdir()), [])
        self.worker.assert_not_awaited()
        async with self.sessions() as db:
            self.assertIsNotNone(await db.get(Token, token))
            self.assertEqual((await db.scalars(select(Job))).all(), [])
