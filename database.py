import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import Request
from sqlalchemy import (
    DDL,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    event,
    func,
    text,
)
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Mapped, declarative_base, mapped_column, relationship

import settings  # noqa: F401 — load .env before reading DATABASE_URL
from template_defaults import POSTGRES_TEMPLATE_STATEMENTS, SQLITE_TEMPLATE_TRIGGER

DATABASE_URL = os.getenv("DATABASE_URL")

engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
Base = declarative_base()

# --- ТАБЛИЦЫ ---

class Clinic(Base):
    """Таблица клиник для группировки юзеров и будущего биллинга"""
    __tablename__ = "clinics"
    
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String, nullable=False)
    billing_plan: Mapped[str] = mapped_column(String, default="trial") 
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    
    users = relationship("User", back_populates="clinic")

class User(Base):
    """Таблица пользователей (врачей, админов, суперадминов)"""
    __tablename__ = "users"
    
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    clinic_id: Mapped[str] = mapped_column(String, ForeignKey("clinics.id", ondelete="CASCADE"), nullable=True)
    
    email: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String, nullable=False)
    phone_number: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    
    full_name: Mapped[str] = mapped_column(String, nullable=False)
    specialization: Mapped[str] = mapped_column(String, nullable=True)
    role: Mapped[str] = mapped_column(String, default="doctor") # 'doctor', 'admin', 'superadmin'
    total_consultations: Mapped[int] = mapped_column(Integer, default=0)
    total_audio_sec: Mapped[float] = mapped_column(Float, default=0.0)
    
    # НОВОЕ ДЛЯ БИЛЛИНГА И БЕЗОПАСНОСТИ (Выставляется через DBeaver)
    subscription_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    is_temporary_password: Mapped[bool] = mapped_column(default=False)
    
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    clinic = relationship("Clinic", back_populates="users")
    jobs = relationship("Job", back_populates="user")
    logs = relationship("Log", back_populates="user")
    sessions = relationship("UserSession", back_populates="user")
    audit_logs = relationship("AuditLog", back_populates="user")

class UserTemplate(Base):
    """Private, persistent consultation instructions owned by one account."""

    __tablename__ = "user_templates"
    __table_args__ = (
        CheckConstraint(
            "length(name) BETWEEN 1 AND 120 AND length(trim(name)) > 0",
            name="user_templates_name_check",
        ),
        CheckConstraint(
            "length(prompt) BETWEEN 1 AND 15000 AND length(trim(prompt)) > 0",
            name="user_templates_prompt_check",
        ),
        Index("ix_user_templates_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        onupdate=lambda: datetime.now(timezone.utc),
    )


# create_all is used by init_db, tests and the local demo. Production upgrades
# use migrations/001_user_templates.sql, which installs the same PostgreSQL DDL.
for statement in POSTGRES_TEMPLATE_STATEMENTS:
    event.listen(
        UserTemplate.__table__,
        "after_create",
        DDL(statement).execute_if(dialect="postgresql"),
    )
event.listen(
    UserTemplate.__table__,
    "after_create",
    DDL(SQLITE_TEMPLATE_TRIGGER).execute_if(dialect="sqlite"),
)


class Token(Base):
    __tablename__ = "tokens"
    token: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class AuthCode(Base):
    __tablename__ = "auth_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(6), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)

class LoginAttempt(Base):
    __tablename__ = "login_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True
    )
    attempts: Mapped[int] = mapped_column(Integer, default=1)
    last_attempt: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    locked_until: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

class Job(Base):
    __tablename__ = "jobs"
    job_id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), index=True) 
    status: Mapped[str] = mapped_column(String)
    encrypted_result: Mapped[bytes] = mapped_column(LargeBinary, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="jobs")

class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    ip_address: Mapped[str] = mapped_column(String, nullable=False)
    user_agent: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    client_type: Mapped[str] = mapped_column(String(7), server_default="web")

    user = relationship("User", back_populates="sessions")


class DesktopAuthGrant(Base):
    __tablename__ = "desktop_auth_grants"

    code_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    browser_session_id: Mapped[str] = mapped_column(String)
    kick_session_id: Mapped[Optional[str]] = mapped_column(String)
    port: Mapped[int] = mapped_column(Integer)
    code_challenge: Mapped[str] = mapped_column(String(43))
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class TrustedBrowser(Base):
    __tablename__ = "trusted_browsers"

    token_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    last_login_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), index=True)
    action: Mapped[str] = mapped_column(String, nullable=False)
    job_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    ip_address: Mapped[str] = mapped_column(String, nullable=False)
    user_agent: Mapped[str] = mapped_column(String, nullable=False)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="audit_logs")

class Log(Base):
    __tablename__ = "logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(String, index=True)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(String) 
    duration_sec: Mapped[float] = mapped_column(Float, nullable=True)
    file_size_mb: Mapped[float] = mapped_column(Float, nullable=True)
    transcription_time_ms: Mapped[int] = mapped_column(Integer, nullable=True)
    llm_time_ms: Mapped[int] = mapped_column(Integer, nullable=True)
    total_processing_ms: Mapped[int] = mapped_column(Integer, nullable=True)
    model_transcribe: Mapped[str] = mapped_column(String, nullable=True)
    model_llm: Mapped[str] = mapped_column(String, nullable=True)
    instruction_len: Mapped[int] = mapped_column(Integer, nullable=True)
    result_len: Mapped[int] = mapped_column(Integer, nullable=True)
    error_stage: Mapped[str] = mapped_column(String, nullable=True)
    error_message: Mapped[str] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="logs")

async def create_audit_log(
    db: AsyncSession,
    request: Request,
    user_id: str,
    action: str,
    job_id: Optional[str] = None,
    details: Optional[str] = None,
) -> None:
    ip = request.client.host if request.client else "unknown"
    ua = request.headers.get("user-agent", "unknown")
    db.add(AuditLog(
        user_id=user_id,
        action=action,
        job_id=job_id,
        ip_address=ip,
        user_agent=ua,
        details=details,
    ))
    await db.commit()

async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        
        view_sql = """
        CREATE OR REPLACE VIEW admin_doctor_stats_view AS
        SELECT 
            l.user_id,
            u.clinic_id,
            u.full_name,
            u.specialization,
            DATE_TRUNC('month', l.created_at) AS month,
            COUNT(l.id) AS total_jobs,
            COUNT(CASE WHEN l.status = 'success' THEN 1 END) AS successful_jobs,
            SUM(l.duration_sec) AS total_audio_sec,
            SUM(l.file_size_mb) AS total_mb
        FROM logs l
        JOIN users u ON l.user_id = u.id
        GROUP BY l.user_id, u.clinic_id, u.full_name, u.specialization, DATE_TRUNC('month', l.created_at);
        """
        await conn.execute(text(view_sql))

        append_only_statements = [
            """
            CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
            RETURNS TRIGGER AS $$
            BEGIN
                IF TG_OP = 'UPDATE' THEN
                    RAISE EXCEPTION 'Table % is append-only', TG_TABLE_NAME;
                ELSIF TG_OP = 'DELETE' THEN
                    IF OLD.created_at >= (NOW() - INTERVAL '1 year') THEN
                        RAISE EXCEPTION 'Table % records cannot be deleted before 1 year', TG_TABLE_NAME;
                    END IF;
                END IF;
                RETURN OLD;
            END;
            $$ LANGUAGE plpgsql;
            """,
            "DROP TRIGGER IF EXISTS logs_append_only ON logs;",
            """
            CREATE TRIGGER logs_append_only
                BEFORE UPDATE OR DELETE ON logs
                FOR EACH ROW
                EXECUTE PROCEDURE prevent_append_only_mutation();
            """,
            "DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;",
            """
            CREATE TRIGGER audit_logs_append_only
                BEFORE UPDATE OR DELETE ON audit_logs
                FOR EACH ROW
                EXECUTE PROCEDURE prevent_append_only_mutation();
            """
        ]

        # Выполняем каждую команду по очереди, чтобы драйвер не ругался
        for statement in append_only_statements:
            if statement.strip():
                await conn.execute(text(statement))

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session
