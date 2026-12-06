"""Bounded audio ingestion shared by the production endpoint and its tests."""

import asyncio
import os
import tempfile
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Optional

from fastapi import HTTPException, Request, UploadFile
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from database import AuditLog, Job, Token, User

MAX_AUDIO_BYTES = 40 * 1024 * 1024
_tasks: set[asyncio.Task] = set()


async def accept_upload(
    request: Request,
    file: UploadFile,
    instruction: str,
    consent: bool,
    token: str,
    request_id: Optional[uuid.UUID],
    user: User,
    db: AsyncSession,
    worker: Callable[[str, str, str, str], Awaitable[None]],
) -> dict[str, str]:
    """A client request UUID maps to one user-scoped job primary key.

    The primary key also arbitrates concurrent retries across API processes.
    Legacy clients without a request UUID continue to get a new job per upload.
    """
    user_id = str(user.id)
    job_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"dictum:{user_id}:{request_id}")) if request_id else str(uuid.uuid4())
    if request_id:
        existing = await db.get(Job, job_id)
        if existing:
            return {"status": "queued", "job_id": existing.job_id}
    if not user.subscription_expires_at or user.subscription_expires_at < datetime.utcnow():
        raise HTTPException(402, "У вас нет активной подписки MedScribe. Доступ заблокирован.")
    if not consent:
        raise HTTPException(400, "Для обработки аудио необходимо согласие пациента.")
    content_type = (file.content_type or "").split(";")[0].lower()
    extensions = {"audio/webm": ".webm", "video/webm": ".webm", "audio/mp4": ".m4a", "video/mp4": ".mp4",
                  "audio/ogg": ".ogg", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav",
                  "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/flac": ".flac"}
    if content_type not in extensions:
        raise HTTPException(415, "Неподдерживаемый формат аудио.")
    token_exists = await db.scalar(select(Token.token).where(
        Token.token == token, Token.created_at > datetime.utcnow() - timedelta(minutes=5)
    ))
    if not token_exists:
        raise HTTPException(403, "Token invalid or expired")

    path: Optional[str] = None
    accepted = False
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=extensions[content_type]) as output:
            path = output.name
            size = 0
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_AUDIO_BYTES:
                    raise HTTPException(413, "Размер аудиозаписи превышает 40 МБ.")
                await asyncio.to_thread(output.write, chunk)
        if not size:
            raise HTTPException(400, "Аудиозапись пуста.")

        # Account deletion takes the same lock before anonymizing existing jobs.
        is_active = await db.scalar(
            select(User.is_active).where(User.id == user_id).with_for_update()
        )
        if not is_active:
            raise HTTPException(401, "Сессия истекла. Войдите заново.")

        consumed = await db.execute(delete(Token).where(
            Token.token == token, Token.created_at > datetime.utcnow() - timedelta(minutes=5)
        ).returning(Token.token))
        if consumed.scalar_one_or_none() is None:
            await db.rollback()
            existing = await db.get(Job, job_id) if request_id else None
            if existing:
                return {"status": "queued", "job_id": existing.job_id}
            raise HTTPException(403, "Token invalid or expired")
        db.add(Job(job_id=job_id, user_id=user_id, status="processing_upload"))
        for action in ("audio_upload_started", "patient_consent_confirmed"):
            db.add(AuditLog(user_id=user_id, action=action, job_id=job_id,
                            ip_address=request.client.host if request.client else "unknown",
                            user_agent=request.headers.get("user-agent", "unknown")))
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            existing = await db.get(Job, job_id) if request_id else None
            if existing:
                return {"status": "queued", "job_id": existing.job_id}
            raise
        accepted = True
        task = asyncio.create_task(worker(job_id, path, instruction, user_id))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)
        return {"status": "queued", "job_id": job_id}
    finally:
        await file.close()
        if path and not accepted:
            try:
                os.unlink(path)
            except FileNotFoundError:
                pass
