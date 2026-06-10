import os
import uuid
from datetime import datetime
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import declarative_base, Mapped, mapped_column, relationship
from sqlalchemy import String, Integer, Float, DateTime, LargeBinary, Text, text, ForeignKey, Enum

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
    billing_plan: Mapped[str] = mapped_column(String, default="trial") # Задел на биллинг
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    
    # Связь с юзерами
    users = relationship("User", back_populates="clinic")

class User(Base):
    """Таблица пользователей (врачей, админов, суперадминов)"""
    __tablename__ = "users"
    
    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    clinic_id: Mapped[str] = mapped_column(String, ForeignKey("clinics.id", ondelete="CASCADE"), nullable=True)
    
    email: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String, nullable=False)
    
    full_name: Mapped[str] = mapped_column(String, nullable=False)
    specialization: Mapped[str] = mapped_column(String, nullable=True)
    role: Mapped[str] = mapped_column(String, default="doctor") # 'doctor', 'admin', 'superadmin'
    
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    # Связи
    clinic = relationship("Clinic", back_populates="users")
    jobs = relationship("Job", back_populates="user")
    logs = relationship("Log", back_populates="user")

class Token(Base):
    __tablename__ = "tokens"
    token: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Job(Base):
    __tablename__ = "jobs"

    job_id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    # ЖЕСТКИЙ FOREIGN KEY - теперь работа обязательно привязана к существующему юзеру
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), index=True) 
    status: Mapped[str] = mapped_column(String)
    encrypted_result: Mapped[bytes] = mapped_column(LargeBinary, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="jobs")

class Log(Base):
    __tablename__ = "logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = mapped_column(String, index=True)
    # ЖЕСТКИЙ FOREIGN KEY
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), index=True) 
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


# --- ИНИЦИАЛИЗАЦИЯ И ADMIN VIEW ---

async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        
        # Обновленный Admin View с JOIN таблицы users, чтобы получить clinic_id
        # Это позволит Bubble запрашивать стату только для врачей конкретной клиники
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

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session
