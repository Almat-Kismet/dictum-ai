import os
import logging
from enum import Enum
import httpx
from typing import Dict, Any, Optional
from fastapi import APIRouter, HTTPException, BackgroundTasks, Depends
from fastapi.security import APIKeyHeader
from pydantic import BaseModel

MIXPANEL_TOKEN = os.getenv("MIXPANEL_TOKEN")
DICTUM_API_KEY = os.getenv("DICTUM_API_KEY")
api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)

# Создаем роутер, который потом подключим в main.py
analytics_router = APIRouter(prefix="/analytics", tags=["Analytics"])

# --- СХЕМЫ ДЛЯ BUBBLE ---
class AllowedMixpanelEvents(str, Enum):
    session_started = "Session Started"
    page_changed = "Page Changed"
    recording_started = "Recording Started"
    recording_paused = "Recording Paused"
    recording_cancelled = "Recording Cancelled"
    upload_started = "Upload Started"
    text_copied = "Text Copied"
    text_edited = "Text Edited"
    scribe_success = "Scribe Success"
    result_retrieved = "Result Retrieved"


class CustomEventPayload(BaseModel):
    event_name: AllowedMixpanelEvents
    user_id: str
    properties: Optional[Dict[str, Any]] = {}

# --- ВНУТРЕННИЕ ФУНКЦИИ (вызываются из бэкенда) ---

async def send_to_mixpanel(event_name: str, distinct_id: str, properties: dict = None):
    """Базовая функция отправки ивентов в Mixpanel"""
    if not MIXPANEL_TOKEN:
        return

    props = properties or {}
    props["token"] = MIXPANEL_TOKEN
    props["distinct_id"] = distinct_id

    payload = {
        "event": event_name,
        "properties": props
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post("https://api.mixpanel.com/track", json=[payload])
            response.raise_for_status()
    except Exception as ex:
        logging.warning(f"Mixpanel tracking failed for '{event_name}': {ex}")

async def track_scribe_success(user_id: str, duration_sec: float, processing_ms: int, file_size_mb: float):
    """Специфичный трекинг для успешной транскрибации"""
    await send_to_mixpanel(
        event_name="Scribe Success",
        distinct_id=user_id,
        properties={
            "duration": round(duration_sec),
            "processing_sec": round(processing_ms / 1000, 1),
            "file_size_mb": round(file_size_mb, 2)
        }
    )

async def track_result_retrieved(user_id: str, job_id: str):
    """Трекинг момента, когда врач реально получил результат на фронт"""
    await send_to_mixpanel(
        event_name="Result Retrieved",
        distinct_id=user_id,
        properties={"job_id": job_id}
    )

# --- ОТКРЫТЫЕ ENDPOINTS (для Bubble API Connector) ---

@analytics_router.post("/track")
async def track_custom_event(
    payload: CustomEventPayload,
    background_tasks: BackgroundTasks,
    api_key: Optional[str] = Depends(api_key_header),
):
    """
    Эндпоинт для Bubble. Bubble отправляет JSON, а сервер в фоне пушит его в Mixpanel.
    """
    if not MIXPANEL_TOKEN:
        raise HTTPException(status_code=503, detail="Mixpanel token not configured on server.")

    if not DICTUM_API_KEY:
        raise HTTPException(status_code=503, detail="API key not configured on server.")

    if api_key != DICTUM_API_KEY:
        raise HTTPException(status_code=403, detail="Invalid API key.")
    
    # Отправляем задачу в фон, чтобы не тормозить Bubble (BackgroundTasks - фича FastAPI)
    background_tasks.add_task(
        send_to_mixpanel, 
        event_name=payload.event_name, 
        distinct_id=payload.user_id, 
        properties=payload.properties
    )
    
    return {"status": "event_queued", "event": payload.event_name}
