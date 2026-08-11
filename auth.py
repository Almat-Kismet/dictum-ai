import os
import re
import uuid
import random
import asyncio
import smtplib
from datetime import datetime, timedelta
from typing import Optional
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, update, func
from passlib.context import CryptContext
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr

from database import get_db, User, Clinic, AuthCode, LoginAttempt, UserSession, Job, create_audit_log, AuditLog

TOS_VERSION = os.getenv("TOS_VERSION", "1.0")
PRIVACY_POLICY_VERSION = os.getenv("PRIVACY_POLICY_VERSION", "1.0")

SECRET_KEY = os.getenv("JWT_SECRET", "super_secret_fallback_key")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 12  # Токен живет 12 часов
MAX_ACTIVE_SESSIONS = 2
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
PRE_AUTH_TOKEN_MINUTES = 5
CODE_TTL_MINUTES = 5
LOCKOUT_MESSAGE = "Слишком много неудачных попыток. Попробуйте через 15 минут"
SMTP_SERVER = os.getenv("SMTP_SERVER")
SMTP_PORT = int(os.getenv("SMTP_PORT", 587))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

auth_router = APIRouter(prefix="/auth", tags=["Authentication"])

# Регулярное выражение для Password Policy: минимум 8 символов, 1 цифра, 1 заглавная, 1 спецсимвол
PASSWORD_REGEX = re.compile(r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$")

class UserCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    specialization: Optional[str] = None
    clinic_id: Optional[str] = None

class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str

class Verify2FARequest(BaseModel):
    code: str
    kick_session_id: Optional[str] = None

def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password):
    return pwd_context.hash(password)

def validate_password_strength(password: str):
    if not PASSWORD_REGEX.match(password):
        raise HTTPException(
            status_code=400, 
            detail="Пароль должен быть не менее 8 символов, содержать хотя бы одну цифру, одну заглавную букву и один специальный символ (@$!%*?&#)."
        )

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=15)
    to_encode.update({"exp": expire, "session_id": str(uuid.uuid4())})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def create_pre_auth_token(user_id: str):
    return create_access_token(
        data={"sub": user_id, "status": "awaiting_2fa"},
        expires_delta=timedelta(minutes=PRE_AUTH_TOKEN_MINUTES),
    )

def generate_2fa_code():
    return f"{random.randint(0, 999999):06d}"

def _send_2fa_email_sync(to_email: str, code: str):
    if not SMTP_SERVER or not SMTP_USER or not SMTP_PASSWORD:
        raise HTTPException(status_code=503, detail="Сервис отправки кодов временно недоступен")

    msg = MIMEMultipart()
    msg["From"] = SMTP_USER
    msg["To"] = to_email
    msg["Subject"] = "Код подтверждения входа — Dictum AI"
    msg.attach(
        MIMEText(
            (
                "Здравствуйте!\n\n"
                f"Ваш код подтверждения входа в Dictum AI: {code}\n"
                f"Код действует {CODE_TTL_MINUTES} минут.\n\n"
                "Если вы не запрашивали вход, просто проигнорируйте это письмо."
            ),
            "plain",
            "utf-8",
        )
    )

    with smtplib.SMTP(SMTP_SERVER, SMTP_PORT) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.send_message(msg)

async def send_2fa_email(to_email: str, code: str):
    await asyncio.to_thread(_send_2fa_email_sync, to_email, code)

def ensure_not_locked(attempt: Optional[LoginAttempt]):
    if attempt and attempt.locked_until and attempt.locked_until > datetime.utcnow():
        raise HTTPException(status_code=423, detail=LOCKOUT_MESSAGE)

async def record_failed_attempt(db: AsyncSession, user_id: str):
    now = datetime.utcnow()
    attempt_result = await db.execute(select(LoginAttempt).where(LoginAttempt.user_id == user_id))
    attempt = attempt_result.scalar_one_or_none()

    if not attempt:
        db.add(LoginAttempt(user_id=user_id, attempts=1, last_attempt=now))
        await db.commit()
        return

    if attempt.locked_until and attempt.locked_until <= now:
        attempt.attempts = 1
        attempt.locked_until = None
        attempt.last_attempt = now
    else:
        attempt.attempts += 1
        attempt.last_attempt = now
        if attempt.attempts >= MAX_FAILED_ATTEMPTS:
            attempt.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)

    await db.commit()

async def reset_login_attempts(db: AsyncSession, user_id: str):
    await db.execute(delete(LoginAttempt).where(LoginAttempt.user_id == user_id))
    await db.commit()

async def get_current_user(
    request: Request, 
    token_from_header: str = Depends(oauth2_scheme), 
    db: AsyncSession = Depends(get_db)
):
    token = token_from_header or request.cookies.get("access_token")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated (Token missing)")
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("status") == "awaiting_2fa":
            raise HTTPException(status_code=401, detail="Pre-auth token not valid for this endpoint")
        user_id: str = payload.get("sub")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid token structure")
        session_id: str = payload.get("session_id")
        if not session_id:
            raise HTTPException(status_code=401, detail="Invalid token structure")
    except JWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {str(e)}")

    session_result = await db.execute(select(UserSession).where(UserSession.id == session_id))
    if session_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
        
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return user

@auth_router.post("/register")
async def register_user(user_data: UserCreate, db: AsyncSession = Depends(get_db)):
    validate_password_strength(user_data.password)
    
    result = await db.execute(select(User).where(User.email == user_data.email))
    if result.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")

    if user_data.clinic_id:
        clinic_result = await db.execute(select(Clinic).where(Clinic.id == user_data.clinic_id))
        if not clinic_result.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Clinic not found")

    hashed_pwd = get_password_hash(user_data.password)
    new_user = User(
        email=user_data.email, 
        hashed_password=hashed_pwd, 
        full_name=user_data.full_name,
        specialization=user_data.specialization, 
        clinic_id=user_data.clinic_id, 
        role="doctor",
        is_temporary_password=False
    )
    db.add(new_user)
    await db.commit()
    await db.refresh(new_user)

    return {
        "status": "success",
        "user_id": str(new_user.id),
        "role": new_user.role,
        "detail": "Аккаунт создан. Войдите с email и паролем.",
    }

@auth_router.post("/login")
async def login(response: Response, form_data: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == form_data.username))
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    attempt_result = await db.execute(select(LoginAttempt).where(LoginAttempt.user_id == user.id))
    ensure_not_locked(attempt_result.scalar_one_or_none())

    if not verify_password(form_data.password, user.hashed_password):
        await record_failed_attempt(db, str(user.id))
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    code = generate_2fa_code()
    expires_at = datetime.utcnow() + timedelta(minutes=CODE_TTL_MINUTES)
    await db.execute(delete(AuthCode).where(AuthCode.user_id == user.id))
    db.add(AuthCode(user_id=str(user.id), code=code, expires_at=expires_at))
    await db.commit()

    await send_2fa_email(user.email, code)
    pre_auth_token = create_pre_auth_token(str(user.id))
    return {"status": "2fa_required", "pre_auth_token": pre_auth_token}

@auth_router.post("/verify-2fa")
async def verify_2fa(
    req_data: Verify2FARequest,
    request: Request,
    response: Response,
    token_from_header: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    if not token_from_header:
        raise HTTPException(status_code=401, detail="Pre-auth token required")

    try:
        payload = jwt.decode(token_from_header, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("status") != "awaiting_2fa":
            raise HTTPException(status_code=401, detail="Invalid pre-auth token")
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid pre-auth token")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid pre-auth token")

    # ИСПРАВЛЕНО: убрали `.login_attempts.` 
    attempt_result = await db.execute(select(LoginAttempt).where(LoginAttempt.user_id == user_id))
    ensure_not_locked(attempt_result.scalar_one_or_none())

    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    now = datetime.utcnow()
    
    # Оборонительный фикс: восстанавливаем ведущие нули, если они вдруг потерялись по дороге
    input_code = req_data.code.strip()
    if input_code.isdigit() and len(input_code) < 6:
        input_code = input_code.zfill(6)

    code_result = await db.execute(
        select(AuthCode).where(
            AuthCode.user_id == user_id,
            AuthCode.code == input_code,
            AuthCode.expires_at > now,
        )
    )
    auth_code = code_result.scalar_one_or_none()
    if not auth_code:
        await record_failed_attempt(db, user_id)
        raise HTTPException(status_code=401, detail="Неверный или просроченный код")

    # Если фронтенд указал сессию для «выбивания» — удаляем её ДО проверки лимита
    if req_data.kick_session_id:
        await db.execute(
            delete(UserSession).where(UserSession.id == req_data.kick_session_id)
        )
        await db.commit()

    # Проверяем лимит сессий ДО ТОГО, как удалить AuthCode из базы
    session_count_result = await db.execute(
        select(func.count()).select_from(UserSession).where(UserSession.user_id == user.id)
    )
    if session_count_result.scalar_one() >= MAX_ACTIVE_SESSIONS:
        sessions_result = await db.execute(
            select(UserSession).where(UserSession.user_id == user.id)
        )
        sessions = sessions_result.scalars().all()
        return {
            "status": "session_limit_exceeded",
            "active_sessions": [
                {
                    "id": s.id,
                    "ip_address": s.ip_address,
                    "user_agent": s.user_agent,
                    "created_at": s.created_at.isoformat(),
                }
                for s in sessions
            ],
        }

    # Удаляем код и сбрасываем попытки только тогда, когда лимит успешно пройден!
    await db.execute(delete(AuthCode).where(AuthCode.user_id == user_id))
    await db.commit()
    await reset_login_attempts(db, user_id)

    access_token = create_access_token(
        data={"sub": str(user.id), "role": user.role, "clinic_id": user.clinic_id},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    payload = jwt.decode(access_token, SECRET_KEY, algorithms=[ALGORITHM])
    session_id = payload["session_id"]
    ip_address = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent", "unknown")
    db.add(UserSession(
        id=session_id,
        user_id=str(user.id),
        ip_address=ip_address,
        user_agent=user_agent,
    ))
    await db.commit()
    await create_audit_log(db, request, str(user.id), "login_success")

    tos_action = f"tos_accepted_v{TOS_VERSION}"
    tos_check = await db.execute(select(AuditLog).where(AuditLog.user_id == str(user.id), AuditLog.action == tos_action))
    if not tos_check.scalar_one_or_none():
        await create_audit_log(db, request, str(user.id), tos_action)

    pp_action = f"privacy_policy_accepted_v{PRIVACY_POLICY_VERSION}"
    pp_check = await db.execute(select(AuditLog).where(AuditLog.user_id == str(user.id), AuditLog.action == pp_action))
    if not pp_check.scalar_one_or_none():
        await create_audit_log(db, request, str(user.id), pp_action)

    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=True,
        secure=True,
        samesite="lax",
        domain=".dictum.kz",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "is_temporary_password": user.is_temporary_password,
    }

@auth_router.post("/change-password")
async def change_password(
    req_data: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(req_data.old_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Старый пароль введен неверно.")
    
    validate_password_strength(req_data.new_password)
    
    new_hashed = get_password_hash(req_data.new_password)
    await db.execute(
        update(User).where(User.id == current_user.id).values(hashed_password=new_hashed, is_temporary_password=False)
    )
    await db.commit()
    await create_audit_log(db, request, str(current_user.id), "password_changed")
    return {"status": "success", "detail": "Пароль успешно изменен."}

@auth_router.get("/subscription_status")
async def get_subscription_status(current_user: User = Depends(get_current_user)):
    if not current_user.subscription_expires_at:
        return {"status": "expired"}
    if current_user.subscription_expires_at > datetime.utcnow():
        return {"status": "active"}
    return {"status": "expired"}

@auth_router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    token_from_header: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    token = token_from_header or request.cookies.get("access_token")
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            session_id = payload.get("session_id")
            user_id = payload.get("sub")
            if session_id:
                await db.execute(delete(UserSession).where(UserSession.id == session_id))
                await db.commit()
            if user_id and payload.get("status") != "awaiting_2fa":
                await create_audit_log(db, request, user_id, "logout")
        except JWTError:
            pass

    response.delete_cookie("access_token", secure=True, samesite="lax", domain=".dictum.kz")
    return {"status": "logged_out"}

@auth_router.get("/me")
async def get_me(current_user: User = Depends(get_current_user)):
    return {
        "status": "authenticated",
        "user_id": str(current_user.id),
        "is_temporary_password": current_user.is_temporary_password,
    }

@auth_router.delete("/me")
async def delete_account(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        update(Job)
        .where(Job.user_id == current_user.id)
        .values(encrypted_result=None, status="anonymized")
    )
    await db.execute(delete(UserSession).where(UserSession.user_id == current_user.id))
    await db.execute(
        update(User).where(User.id == current_user.id).values(
            full_name="Удаленный пользователь",
            phone_number=None,
            specialization=None,
            is_active=False,
            email=f"deleted_{uuid.uuid4()}@deleted.dictum.kz",
        )
    )
    await db.commit()
    await create_audit_log(db, request, str(current_user.id), "account_deleted")
    response.delete_cookie("access_token", secure=True, samesite="lax", domain=".dictum.kz")
    return {"status": "account_deleted"}