"""Processing failures must not report success or erase an already saved report."""
import asyncio
import os
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from cryptography.fernet import Fernet
from fastapi import Request, Response
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("JWT_SECRET", "test-only-secret-never-use-in-production-123456789")
# Importing the ASGI app initializes clients, but these tests never call them.
with patch.dict(os.environ, {"ENCRYPTION_KEY": Fernet.generate_key().decode(),
                            "DEEPINFRA_API_KEY": "test-only", "GROQ_API_KEY": "test-only",
                            "FRONTEND_URL": "http://localhost"}):
    import main
    from auth import delete_account, get_current_user
    from database import Base, Job, User, get_db


class ApiErrorTests(unittest.IsolatedAsyncioTestCase):
    async def test_template_delete_server_error_preserves_cors_headers(self):
        database = SimpleNamespace(
            scalar=AsyncMock(side_effect=RuntimeError("test database failure"))
        )
        origin = "https://app.dictum.kz"
        with patch.dict(
            main.api.dependency_overrides,
            {get_current_user: lambda: User(id="doctor"), get_db: lambda: database},
        ):
            async with AsyncClient(
                transport=ASGITransport(app=main.app, raise_app_exceptions=False),
                base_url="https://api.dictum.kz",
            ) as client:
                response = await client.delete(
                    "/templates/example", headers={"Origin": origin}
                )

        database.scalar.assert_awaited_once()
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], origin)
        self.assertEqual(response.headers["Access-Control-Allow-Credentials"], "true")


class ProcessingTests(unittest.IsolatedAsyncioTestCase):
    async def test_overlong_audio_is_rejected_before_transcription_and_cleaned_up(self):
        with tempfile.NamedTemporaryFile(delete=False) as file:
            file.write(b"test-only")
            path = file.name
        status = AsyncMock(return_value=True)
        transcribe = AsyncMock()
        try:
            with patch.object(main, "update_job_status", status), \
                 patch.object(main, "compress_audio", AsyncMock(return_value=path)), \
                 patch.object(main, "audio_duration", AsyncMock(return_value=3602)), \
                 patch.object(main, "transcribe_with_retry", transcribe), \
                 patch.object(main, "AsyncSessionLocal") as sessions, \
                 patch.object(main, "send_error_email", AsyncMock()):
                sessions.return_value.__aenter__.return_value.add = MagicMock()
                sessions.return_value.__aenter__.return_value.commit = AsyncMock()
                await main.process_job("job", path, "prompt", "doctor")
            transcribe.assert_not_awaited()
            self.assertEqual(status.call_args.args, ("job", "error"))
            self.assertFalse(Path(path).exists())
        finally:
            Path(path).unlink(missing_ok=True)

    async def test_logging_failure_does_not_erase_saved_result(self):
        with tempfile.NamedTemporaryFile(delete=False) as file:
            file.write(b"test-only")
            path = file.name
        status = AsyncMock(return_value=True)
        response = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
            content=json.dumps({"sections": [{"title": "Custom heading", "content": "Test report"}]})
        ))])
        try:
            with patch.object(main, "update_job_status", status), \
                 patch.object(main, "compress_audio", AsyncMock(return_value=path)), \
                 patch.object(main, "audio_duration", AsyncMock(return_value=10)), \
                 patch.object(main, "transcribe_with_retry", AsyncMock(return_value=(SimpleNamespace(text="Test"), "test"))), \
                 patch.object(main.openai_client.chat.completions, "create", AsyncMock(return_value=response)), \
                 patch.object(main, "AsyncSessionLocal") as sessions, \
                 patch.object(main, "send_error_email", AsyncMock()):
                sessions.return_value.__aenter__.return_value.add = MagicMock()
                sessions.return_value.__aenter__.return_value.commit = AsyncMock(side_effect=RuntimeError("test log failure"))
                await main.process_job("job", path, "prompt", "doctor")
            self.assertEqual(status.call_args.args[1], "done")
            self.assertIn("Test report", status.call_args.args[2])
            self.assertIn("Требуется проверка врачом", status.call_args.args[2])
            saved = json.loads(status.call_args.args[2])
            self.assertEqual(saved["sections"][0], {"title": "Custom heading", "content": "Test report"})
            self.assertFalse(Path(path).exists())
        finally:
            Path(path).unlink(missing_ok=True)

    async def test_result_persistence_error_is_propagated(self):
        with patch.object(main, "AsyncSessionLocal") as sessions:
            db = sessions.return_value.__aenter__.return_value
            db.execute = AsyncMock()
            db.commit = AsyncMock(side_effect=RuntimeError("test database failure"))
            db.rollback = AsyncMock()
            with self.assertRaises(RuntimeError):
                await main.update_job_status("job", "done", "Test report")
            db.rollback.assert_awaited_once()

    async def test_deletion_during_processing_prevents_a_late_result(self):
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        self.addAsyncCleanup(engine.dispose)
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with sessions() as db:
            db.add(User(id="doctor", email="doctor@clinic.kz", full_name="Test", hashed_password="unused"))
            db.add(Job(job_id="job", user_id="doctor", status="processing_upload"))
            await db.commit()

        processing = asyncio.Event()
        resume = asyncio.Event()

        async def complete_report(**kwargs):
            processing.set()
            await resume.wait()
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
                content=json.dumps({"sections": [{"title": "Test", "content": "Test report"}]})
            ))])

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "audio.webm"
            path.write_bytes(b"test-only")
            with patch.object(main, "AsyncSessionLocal", sessions), \
                 patch.object(main, "compress_audio", AsyncMock(return_value=str(path))), \
                 patch.object(main, "audio_duration", AsyncMock(return_value=10)), \
                 patch.object(main, "transcribe_with_retry", AsyncMock(return_value=(SimpleNamespace(text="Test"), "test"))), \
                 patch.object(main.openai_client.chat.completions, "create", complete_report), \
                 patch.object(main, "track_scribe_success", AsyncMock()) as track_success:
                task = asyncio.create_task(main.process_job("job", str(path), "prompt", "doctor"))
                try:
                    await asyncio.wait_for(processing.wait(), timeout=5)
                    async with sessions() as db:
                        current_user = await db.get(User, "doctor")
                        await delete_account(
                            Request({"type": "http", "headers": []}),
                            Response(),
                            current_user,
                            db,
                            "doctor",
                        )
                finally:
                    resume.set()
                    await task
                track_success.assert_not_awaited()
                self.assertFalse(path.exists())

        async with sessions() as db:
            job = await db.get(Job, "job")
            self.assertEqual(job.status, "anonymized")
            self.assertIsNone(job.encrypted_result)


class ReportContractTests(unittest.TestCase):
    def test_anonymization_preserves_json_and_section_boundaries(self):
        saved = main.prepare_report(json.dumps({"sections": [
            {"title": "Осмотр", "content": 'Текст с "кавычками"\nИИН 123456789012'},
            {"title": "План", "content": "Не указано."},
        ]}, ensure_ascii=False))
        sections = json.loads(saved)["sections"]
        self.assertEqual(sections[0]["content"], 'Текст с "кавычками"\nИИН [ИИН УДАЛЕН]')
        self.assertEqual(sections[1], {"title": "План", "content": "Не указано."})
        self.assertIn("Требуется проверка врачом", sections[-1]["content"])

    def test_invalid_model_output_is_rejected(self):
        for content in (None, "", "plain text", "{}", "[]", '{"sections": []}',
                        '{"sections": [{"title": "План", "content": null}]}',
                        '{"sections": [{"title": "План"}]}'):
            with self.subTest(content=content), self.assertRaises(ValueError):
                main.prepare_report(content)
