"""Unit tests for main.py async helpers and endpoint-level logic."""
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

import main


def _patch_session_local(session):
    """Patch main.AsyncSessionLocal so `async with AsyncSessionLocal()` yields session."""
    @asynccontextmanager
    async def _cm(*args, **kwargs):
        yield session

    return patch.object(main, "AsyncSessionLocal", lambda: _cm())


# --- send_error_email ----------------------------------------------------

async def test_send_error_email_noop_without_config(monkeypatch):
    monkeypatch.setattr(main, "ALERT_EMAIL", None)
    with patch.object(main.smtplib, "SMTP") as smtp:
        await main.send_error_email("subj", "body")
    smtp.assert_not_called()


async def test_send_error_email_sends_when_configured(monkeypatch):
    monkeypatch.setattr(main, "ALERT_EMAIL", "ops@example.com")
    monkeypatch.setattr(main, "SMTP_SERVER", "smtp.example.com")
    monkeypatch.setattr(main, "SMTP_USER", "user")
    monkeypatch.setattr(main, "SMTP_PASSWORD", "pass")
    server = MagicMock()
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = server
    with patch.object(main.smtplib, "SMTP", return_value=smtp_cm):
        await main.send_error_email("subj", "body")
    server.send_message.assert_called_once()


async def test_send_error_email_swallows_errors(monkeypatch):
    monkeypatch.setattr(main, "ALERT_EMAIL", "ops@example.com")
    monkeypatch.setattr(main, "SMTP_SERVER", "smtp.example.com")
    with patch.object(main.smtplib, "SMTP", side_effect=RuntimeError("boom")):
        # Should not raise.
        await main.send_error_email("subj", "body")


# --- update_job_status ---------------------------------------------------

async def test_update_job_status_without_text():
    session = AsyncMock()
    with _patch_session_local(session):
        await main.update_job_status("job-1", "processing")
    session.execute.assert_awaited_once()
    session.commit.assert_awaited_once()


async def test_update_job_status_encrypts_text():
    session = AsyncMock()
    with _patch_session_local(session):
        await main.update_job_status("job-1", "done", "secret result")
    session.execute.assert_awaited_once()
    session.commit.assert_awaited_once()
    # The values() payload should carry an encrypted (non-plaintext) blob.
    stmt = session.execute.await_args.args[0]
    blob = stmt.compile().params["encrypted_result"]
    assert blob is not None
    assert b"secret result" not in blob
    assert main.cipher_suite.decrypt(blob).decode() == "secret result"


async def test_update_job_status_rolls_back_on_error():
    session = AsyncMock()
    session.commit.side_effect = RuntimeError("db down")
    with _patch_session_local(session):
        await main.update_job_status("job-1", "processing")
    session.rollback.assert_awaited_once()


# --- transcribe_with_retry ----------------------------------------------

async def test_transcribe_with_retry_returns_on_success(tmp_path):
    audio = tmp_path / "a.wav"
    audio.write_bytes(b"audiodata")
    expected = MagicMock()
    main.groq_client = MagicMock()
    main.groq_client.audio.transcriptions.create = AsyncMock(return_value=expected)
    result = await main.transcribe_with_retry(str(audio))
    assert result is expected


async def test_transcribe_with_retry_retries_then_succeeds(tmp_path):
    audio = tmp_path / "a.wav"
    audio.write_bytes(b"audiodata")
    expected = MagicMock()
    main.groq_client = MagicMock()
    main.groq_client.audio.transcriptions.create = AsyncMock(
        side_effect=[RuntimeError("fail1"), expected]
    )
    with patch.object(main.asyncio, "sleep", new=AsyncMock()):
        result = await main.transcribe_with_retry(str(audio))
    assert result is expected
    assert main.groq_client.audio.transcriptions.create.await_count == 2


async def test_transcribe_with_retry_raises_after_three_failures(tmp_path):
    audio = tmp_path / "a.wav"
    audio.write_bytes(b"audiodata")
    main.groq_client = MagicMock()
    main.groq_client.audio.transcriptions.create = AsyncMock(
        side_effect=RuntimeError("always fails")
    )
    with patch.object(main.asyncio, "sleep", new=AsyncMock()):
        with pytest.raises(RuntimeError):
            await main.transcribe_with_retry(str(audio))
    assert main.groq_client.audio.transcriptions.create.await_count == 3


# --- health_check --------------------------------------------------------

async def test_health_check_ok():
    db = AsyncMock()
    result = await main.health_check(db)
    assert result["status"] == "ok"
    assert "timestamp" in result


async def test_health_check_reports_unhealthy_db():
    db = AsyncMock()
    db.execute.side_effect = RuntimeError("connection refused")
    with patch.object(main, "send_error_email", new=AsyncMock()) as alert:
        with pytest.raises(HTTPException) as exc_info:
            await main.health_check(db)
    assert exc_info.value.status_code == 503
    alert.assert_awaited_once()
