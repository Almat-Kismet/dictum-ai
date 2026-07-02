from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import User, get_db, create_audit_log

audit_router = APIRouter(prefix="/audit", tags=["Audit"])

ALLOWED_ACTIONS = {
    "audio_paused",
    "audio_deleted_before_upload",
    "text_copied",
    "text_edited",
    "prompt_changed",
}

class AuditEventPayload(BaseModel):
    action: str
    job_id: Optional[str] = None
    details: Optional[str] = None

@audit_router.post("/event")
async def log_audit_event(
    payload: AuditEventPayload,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.action not in ALLOWED_ACTIONS:
        raise HTTPException(status_code=400, detail="Invalid audit action")

    await create_audit_log(
        db,
        request,
        str(current_user.id),
        payload.action,
        job_id=payload.job_id,
        details=payload.details,
    )
    return {"status": "logged"}
