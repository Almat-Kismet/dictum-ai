"""Authenticated API for private consultation templates."""

from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user, protect_browser_request
from database import User, UserTemplate, get_db

templates_router = APIRouter(
    prefix="/templates",
    tags=["Templates"],
    dependencies=[Depends(protect_browser_request)],
)

CurrentUser = Annotated[User, Depends(get_current_user)]
DatabaseSession = Annotated[AsyncSession, Depends(get_db)]


class TemplateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    prompt: str = Field(min_length=1, max_length=15000)

    @field_validator("name", "prompt")
    @classmethod
    def reject_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Поле не должно быть пустым")
        # Preserve the instruction's formatting and line breaks.
        return value


class TemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    prompt: str
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def utc_timestamp(self, value: datetime) -> str:
        # SQLite demo timestamps are naive UTC; PostgreSQL uses timestamptz.
        return (
            value.replace(tzinfo=value.tzinfo or timezone.utc)
            .astimezone(timezone.utc)
            .isoformat()
        )


@templates_router.get("", response_model=list[TemplateResponse])
async def list_templates(user: CurrentUser, db: DatabaseSession) -> list[UserTemplate]:
    result = await db.scalars(
        select(UserTemplate)
        .where(UserTemplate.user_id == user.id)
        .order_by(UserTemplate.updated_at.desc(), UserTemplate.id)
    )
    return list(result.all())


async def owned_template(
    db: AsyncSession, user_id: str, template_id: str
) -> UserTemplate:
    template = await db.scalar(
        select(UserTemplate).where(
            UserTemplate.id == template_id, UserTemplate.user_id == user_id
        )
    )
    if template is None:
        raise HTTPException(404, "Шаблон не найден")
    return template


@templates_router.get("/{template_id}", response_model=TemplateResponse)
async def get_template(
    template_id: str, user: CurrentUser, db: DatabaseSession
) -> UserTemplate:
    return await owned_template(db, user.id, template_id)


@templates_router.post("", response_model=TemplateResponse, status_code=201)
async def create_template(
    payload: TemplateInput, user: CurrentUser, db: DatabaseSession
) -> UserTemplate:
    template = UserTemplate(user_id=user.id, **payload.model_dump())
    db.add(template)
    await db.commit()
    await db.refresh(template)
    return template


@templates_router.put("/{template_id}", response_model=TemplateResponse)
async def update_template(
    template_id: str, payload: TemplateInput, user: CurrentUser, db: DatabaseSession
) -> UserTemplate:
    template = await owned_template(db, user.id, template_id)
    template.name = payload.name
    template.prompt = payload.prompt
    template.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(template)
    return template


@templates_router.delete("/{template_id}")
async def delete_template(
    template_id: str, user: CurrentUser, db: DatabaseSession
) -> dict[str, str]:
    deleted_id = await db.scalar(
        delete(UserTemplate)
        .where(UserTemplate.id == template_id, UserTemplate.user_id == user.id)
        .returning(UserTemplate.id)
    )
    if deleted_id is None:
        raise HTTPException(404, "Шаблон не найден")
    await db.commit()
    return {"status": "template_deleted"}
