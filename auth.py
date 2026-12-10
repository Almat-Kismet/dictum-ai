import asyncio
import base64
import hashlib
import os
import re
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, Form, Header, HTTPException, Request, Response
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import JWTError, jwt
from passlib.context import CryptContext
from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
    ValidationError,
)
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from database import (
    AuditLog,
    AuthCode,
    DesktopAuthGrant,
    Job,
    LoginAttempt,
    TrustedBrowser,
    User,
    UserSession,
    get_db,
)
from settings import ALLOWED_ORIGINS, COOKIE_DOMAIN, COOKIE_SECURE, FRONTEND_URL

TOS_VERSION = os.getenv("TOS_VERSION", "1.0")
PRIVACY_POLICY_VERSION = os.getenv("PRIVACY_POLICY_VERSION", "1.0")

SECRET_KEY = os.getenv("JWT_SECRET", "")
if len(SECRET_KEY) < 32:
    raise RuntimeError("JWT_SECRET must contain at least 32 random characters")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 12  # Токен живет 12 часов
TRUSTED_BROWSER_TTL = timedelta(days=30)
MAX_ACTIVE_SESSIONS = 2
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
PRE_AUTH_TOKEN_MINUTES = 5
CODE_TTL_MINUTES = 5
RESEND_COOLDOWN_SECONDS = 60
DESKTOP_CODE_TTL_SECONDS = 60
ACCOUNT_REGISTRATION_EMAIL = "almat.kismet@dictum.kz"
LOCKOUT_MESSAGE = "Слишком много неудачных попыток. Попробуйте через 15 минут"
SMTP_SERVER = os.getenv("SMTP_SERVER")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)


async def protect_browser_request(request: Request, response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    origin = request.headers.get("origin")
    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        and origin
        and origin not in ALLOWED_ORIGINS
    ):
        raise HTTPException(403, "Недопустимый источник запроса")


auth_router = APIRouter(
    prefix="/auth",
    tags=["Authentication"],
    dependencies=[Depends(protect_browser_request)],
)

# Регулярное выражение для Password Policy: минимум 8 символов, 1 цифра, 1 заглавная, 1 спецсимвол
PASSWORD_REGEX = re.compile(
    r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$"
)


AccountName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class AccountRegistration(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    temporary_password: SecretStr
    first_name: AccountName
    last_name: AccountName


class ChangePasswordRequest(BaseModel):
    old_password: str = Field(max_length=256)
    new_password: str = Field(max_length=72)


class Verify2FARequest(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    kick_session_id: Optional[str] = Field(default=None, max_length=100)


class DesktopAuthorizeRequest(BaseModel):
    port: int = Field(strict=True, ge=1, le=65535)
    code_challenge: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    expected_user_id: str = Field(min_length=1, max_length=100)
    kick_session_id: Optional[str] = Field(default=None, max_length=100)


class DesktopExchangeRequest(BaseModel):
    port: int = Field(strict=True, ge=1, le=65535)
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    code_verifier: str = Field(pattern=r"^[A-Za-z0-9._~-]{43,128}$")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except (ValueError, TypeError):
        return False


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def validate_password_strength(password: str) -> None:
    if not PASSWORD_REGEX.fullmatch(password) or len(password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=400,
            detail="Пароль должен содержать от 8 до 72 символов: латинские строчные и заглавные буквы, хотя бы одну цифру и специальный символ (@$!%*?&#).",
        )


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=15)
    to_encode.update({"exp": expire, "session_id": str(uuid.uuid4())})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def create_pre_auth_token(
    user_id: str, challenge_id: int, remember_browser: bool
) -> str:
    return create_access_token(
        data={
            "sub": user_id,
            "status": "awaiting_2fa",
            "challenge_id": challenge_id,
            "remember_browser": remember_browser,
        },
        expires_delta=timedelta(minutes=PRE_AUTH_TOKEN_MINUTES),
    )


def generate_2fa_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _send_2fa_email_sync(to_email: str, code: str) -> None:
    if not SMTP_SERVER or not SMTP_USER or not SMTP_PASSWORD:
        raise HTTPException(
            status_code=503, detail="Сервис отправки кодов временно недоступен"
        )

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

    with smtplib.SMTP(SMTP_SERVER, SMTP_PORT, timeout=10) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.send_message(msg)


async def send_2fa_email(to_email: str, code: str) -> None:
    try:
        await asyncio.to_thread(_send_2fa_email_sync, to_email, code)
    except (smtplib.SMTPException, OSError):
        raise HTTPException(503, "Не удалось отправить код. Попробуйте позже.")


def ensure_not_locked(attempt: Optional[LoginAttempt]):
    if attempt and attempt.locked_until and attempt.locked_until > datetime.utcnow():
        raise HTTPException(status_code=423, detail=LOCKOUT_MESSAGE)


async def record_failed_attempt(db: AsyncSession, user_id: str):
    now = datetime.utcnow()
    attempt_result = await db.execute(
        select(LoginAttempt).where(LoginAttempt.user_id == user_id)
    )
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
    ensure_not_locked(attempt)


def access_identity(token: Optional[str]) -> tuple[str, str]:
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated (Token missing)")
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("status") == "awaiting_2fa":
            raise HTTPException(
                status_code=401, detail="Pre-auth token not valid for this endpoint"
            )
        user_id: str = payload.get("sub")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid token structure")
        session_id: str = payload.get("session_id")
        if not session_id:
            raise HTTPException(status_code=401, detail="Invalid token structure")
    except JWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {str(e)}")
    return user_id, session_id


async def get_authenticated_user(
    request: Request,
    token_from_header: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    user_id, session_id = access_identity(
        token_from_header or request.cookies.get("access_token")
    )
    session_result = await db.execute(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == user_id,
            UserSession.created_at
            > datetime.utcnow() - timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
        )
    )
    if session_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=401, detail="Unauthorized")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return user


async def get_current_user(user: User = Depends(get_authenticated_user)) -> User:
    if user.is_temporary_password:
        raise HTTPException(403, "Необходимо сменить временный пароль")
    return user


def add_audit(db: AsyncSession, request: Request, user_id: str, action: str) -> None:
    """Stage an audit entry in the caller's transaction."""
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            ip_address=request.client.host if request.client else "unknown",
            user_agent=request.headers.get("user-agent", "unknown"),
        )
    )


def clear_auth_cookie(response: Response) -> None:
    response.delete_cookie(
        "access_token", secure=COOKIE_SECURE, samesite="lax", domain=COOKIE_DOMAIN
    )


def can_register_accounts(user: User) -> bool:
    return user.email == ACCOUNT_REGISTRATION_EMAIL and not user.is_temporary_password


@auth_router.post(
    "/admin/accounts",
    status_code=201,
    openapi_extra={"requestBody": {
        "required": True,
        "content": {"application/json": {"schema": AccountRegistration.model_json_schema()}},
    }},
)
async def register_account(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    if not can_register_accounts(current_user):
        raise HTTPException(403, "Доступ к регистрации аккаунтов закрыт.")

    # Default request validation can include the submitted password in the error response.
    try:
        registration = AccountRegistration.model_validate_json(await request.body())
    except ValidationError:
        raise HTTPException(
            422, "Проверьте Email, временный пароль, имя и фамилию."
        ) from None

    full_name = f"{registration.first_name} {registration.last_name}"
    if "\x00" in full_name:
        raise HTTPException(422, "Проверьте имя и фамилию.")

    password = registration.temporary_password.get_secret_value()
    validate_password_strength(password)
    hashed_password = await asyncio.to_thread(get_password_hash, password)
    new_user = User(
        email=registration.email,
        hashed_password=hashed_password,
        full_name=full_name,
        role="doctor",
        is_temporary_password=True,
    )
    db.add(new_user)
    add_audit(db, request, current_user.id, "account_created")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing_id = await db.scalar(
            select(User.id).where(User.email == registration.email)
        )
        if existing_id is not None:
            raise HTTPException(409, "Аккаунт с таким Email уже существует.") from None
        raise
    return {"user_id": new_user.id}


def decode_pre_auth_token(token: Optional[str]) -> dict:
    try:
        payload = jwt.decode(token or "", SECRET_KEY, algorithms=[ALGORITHM])
        if (
            payload.get("status") != "awaiting_2fa"
            or not payload.get("sub")
            or not payload.get("challenge_id")
        ):
            raise JWTError("Invalid challenge")
        return payload
    except JWTError:
        raise HTTPException(401, "Сессия подтверждения истекла. Войдите заново.")


async def check_lockout(db: AsyncSession, user_id: str) -> None:
    result = await db.execute(
        select(LoginAttempt).where(LoginAttempt.user_id == user_id)
    )
    ensure_not_locked(result.scalar_one_or_none())


async def issue_challenge(db: AsyncSession, user: User, remember_browser: bool) -> dict:
    """Caller holds the user row lock through sending and replacing the challenge."""
    now = datetime.utcnow()
    result = await db.execute(
        select(AuthCode)
        .where(AuthCode.user_id == user.id)
        .order_by(AuthCode.id.desc())
        .limit(1)
    )
    previous = result.scalar_one_or_none()
    if previous:
        sent_at = previous.expires_at - timedelta(minutes=CODE_TTL_MINUTES)
        retry_after = RESEND_COOLDOWN_SECONDS - int((now - sent_at).total_seconds())
        if retry_after > 0:
            raise HTTPException(
                429,
                "Подождите перед повторной отправкой кода",
                headers={"Retry-After": str(retry_after)},
            )
    code = generate_2fa_code()
    # Failed SMTP leaves the previous challenge usable.
    await send_2fa_email(user.email, code)
    await db.execute(delete(AuthCode).where(AuthCode.user_id == user.id))
    challenge = AuthCode(
        user_id=user.id,
        code=code,
        expires_at=datetime.utcnow() + timedelta(minutes=CODE_TTL_MINUTES),
    )
    db.add(challenge)
    await db.flush()
    token = create_pre_auth_token(user.id, challenge.id, remember_browser)
    await db.commit()
    return {
        "status": "2fa_required",
        "pre_auth_token": token,
        "expires_in": CODE_TTL_MINUTES * 60,
        "resend_after": RESEND_COOLDOWN_SECONDS,
    }


def digest_token(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def trusted_browser_cookie_name(user_id: str) -> str:
    prefix = "__Host-" if COOKIE_SECURE else ""
    account = hashlib.sha256(user_id.encode("utf-8")).hexdigest()
    return f"{prefix}dictum_trust_{account}"


def clear_trusted_browser_cookie(response: Response, user_id: str) -> None:
    response.delete_cookie(
        trusted_browser_cookie_name(user_id),
        path="/",
        secure=COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )


def read_trusted_browser_token(request: Request, user_id: str) -> Optional[str]:
    token = request.cookies.get(trusted_browser_cookie_name(user_id), "")
    return token if re.fullmatch(r"[A-Za-z0-9_-]{43}", token) else None


@auth_router.post("/login")
async def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    remember_browser: bool = Form(default=False),
    kick_session_id: Optional[str] = Form(default=None, max_length=100),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(User).where(User.email == form_data.username.strip()).with_for_update()
    )
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(401, "Неверный email или пароль")
    await check_lockout(db, user.id)
    if not await asyncio.to_thread(
        verify_password, form_data.password, user.hashed_password
    ):
        await record_failed_attempt(db, user.id)
        raise HTTPException(401, "Неверный email или пароль")
    if remember_browser:
        token = read_trusted_browser_token(request, user.id)
        if token:
            now = datetime.utcnow()
            trusted = await db.scalar(
                select(TrustedBrowser)
                .where(
                    TrustedBrowser.token_digest == digest_token(token),
                    TrustedBrowser.user_id == user.id,
                    TrustedBrowser.last_login_at > now - TRUSTED_BROWSER_TTL,
                )
                .with_for_update()
            )
            if trusted is not None:
                return await complete_login(
                    db, user, request, response, now, kick_session_id, trusted=trusted
                )
    return await issue_challenge(db, user, remember_browser)


async def load_challenge_user(db: AsyncSession, payload: dict) -> User:
    # Serializes login/resend/verify for this user, including across server workers.
    result = await db.execute(
        select(User).where(User.id == payload["sub"]).with_for_update()
    )
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(401, "Аккаунт недоступен")
    await check_lockout(db, user.id)
    return user


@auth_router.post("/resend-2fa")
async def resend_2fa(
    token: Optional[str] = Depends(oauth2_scheme), db: AsyncSession = Depends(get_db)
):
    payload = decode_pre_auth_token(token)
    user = await load_challenge_user(db, payload)
    result = await db.execute(
        select(AuthCode).where(
            AuthCode.id == payload["challenge_id"], AuthCode.user_id == user.id
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(401, "Сессия подтверждения истекла. Войдите заново.")
    return await issue_challenge(db, user, payload.get("remember_browser") is True)


@auth_router.post("/verify-2fa")
async def verify_2fa(
    req_data: Verify2FARequest,
    request: Request,
    response: Response,
    token_from_header: Optional[str] = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    payload = decode_pre_auth_token(token_from_header)
    user = await load_challenge_user(db, payload)
    now = datetime.utcnow()
    result = await db.execute(
        select(AuthCode).where(
            AuthCode.id == payload["challenge_id"],
            AuthCode.user_id == user.id,
            AuthCode.expires_at > now,
        )
    )
    challenge = result.scalar_one_or_none()
    if not challenge:
        raise HTTPException(401, "Сессия подтверждения истекла. Войдите заново.")
    code = req_data.code.strip()
    if not re.fullmatch(r"[0-9]{6}", code) or not secrets.compare_digest(
        code, challenge.code
    ):
        await record_failed_attempt(db, user.id)
        raise HTTPException(400, "Неверный код подтверждения")

    return await complete_login(
        db,
        user,
        request,
        response,
        now,
        req_data.kick_session_id,
        challenge=challenge,
        remember_browser=payload.get("remember_browser") is True,
    )


def session_limit_response(
    sessions: list[UserSession], current_session_id: Optional[str] = None
) -> dict:
    return {
        "status": "session_limit_exceeded",
        "active_sessions": [
            {
                "id": session.id,
                "ip_address": session.ip_address or "unknown",
                "user_agent": session.user_agent or "Unknown device",
                "created_at": session.created_at.isoformat() + "Z",
                "client_type": session.client_type,
                "is_current": session.id == current_session_id,
            }
            for session in sessions
        ],
    }


def stage_session(
    db: AsyncSession, user: User, request: Request, now: datetime, client_type: str
) -> str:
    access_token = create_access_token(
        {"sub": user.id, "role": user.role, "clinic_id": user.clinic_id},
        timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    _, session_id = access_identity(access_token)
    db.add(
        UserSession(
            id=session_id,
            user_id=user.id,
            ip_address=request.client.host if request.client else "unknown",
            user_agent=request.headers.get("user-agent", "unknown"),
            created_at=now,
            client_type=client_type,
        )
    )
    return access_token


async def complete_login(
    db: AsyncSession,
    user: User,
    request: Request,
    response: Response,
    now: datetime,
    kick_session_id: Optional[str],
    *,
    challenge: Optional[AuthCode] = None,
    remember_browser: bool = False,
    trusted: Optional[TrustedBrowser] = None,
) -> dict:
    """Complete an authenticated login while holding the account row lock."""
    await db.execute(
        delete(UserSession).where(
            UserSession.user_id == user.id,
            UserSession.created_at
            <= now - timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
        )
    )
    active_sessions = await db.scalars(
        select(UserSession)
        .where(UserSession.user_id == user.id)
        .order_by(UserSession.created_at)
    )
    sessions = list(active_sessions)
    selected = next(
        (session for session in sessions if session.id == kick_session_id), None
    )
    if selected is not None:
        await db.delete(selected)
        sessions.remove(selected)
    if len(sessions) >= MAX_ACTIVE_SESSIONS:
        result = session_limit_response(sessions)
        await db.commit()
        return result
    access_token = stage_session(db, user, request, now, "web")
    browser_token = None
    if trusted is not None:
        browser_token = read_trusted_browser_token(request, user.id)
        trusted.last_login_at = now
    if challenge is not None:
        await db.delete(challenge)
        if remember_browser:
            previous_token = read_trusted_browser_token(request, user.id)
            if previous_token:
                await db.execute(
                    delete(TrustedBrowser).where(
                        TrustedBrowser.user_id == user.id,
                        TrustedBrowser.token_digest == digest_token(previous_token),
                    )
                )
            browser_token = secrets.token_urlsafe(32)
            db.add(
                TrustedBrowser(
                    token_digest=digest_token(browser_token),
                    user_id=user.id,
                    last_login_at=now,
                )
            )
    await db.execute(delete(LoginAttempt).where(LoginAttempt.user_id == user.id))
    add_audit(db, request, user.id, "login_success")
    for action in (
        f"tos_accepted_v{TOS_VERSION}",
        f"privacy_policy_accepted_v{PRIVACY_POLICY_VERSION}",
    ):
        found = await db.execute(
            select(AuditLog.id)
            .where(AuditLog.user_id == user.id, AuditLog.action == action)
            .limit(1)
        )
        if found.scalar_one_or_none() is None:
            add_audit(db, request, user.id, action)
    # Code consumption, browser trust, session replacement and audit commit together.
    await db.commit()
    response.set_cookie(
        "access_token",
        access_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        domain=COOKIE_DOMAIN,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    if browser_token:
        response.set_cookie(
            trusted_browser_cookie_name(user.id),
            browser_token,
            httponly=True,
            secure=COOKIE_SECURE,
            samesite="lax",
            path="/",
            max_age=int(TRUSTED_BROWSER_TTL.total_seconds()),
        )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "is_temporary_password": user.is_temporary_password,
    }


async def lock_desktop_user(db: AsyncSession, user_id: str) -> User:
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None or not user.is_active:
        raise HTTPException(401, "Сессия истекла. Войдите заново.")
    if user.is_temporary_password:
        raise HTTPException(403, "Необходимо сменить временный пароль")
    return user


async def desktop_sessions(
    db: AsyncSession, user_id: str, browser_id: str, now: datetime
) -> list[UserSession]:
    sessions = list(
        await db.scalars(
            select(UserSession)
            .where(
                UserSession.user_id == user_id,
                UserSession.created_at
                > now - timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
            )
            .order_by(UserSession.created_at, UserSession.id)
            .with_for_update()
        )
    )
    if not any(s.id == browser_id and s.client_type == "web" for s in sessions):
        raise HTTPException(401, "Сессия браузера истекла. Войдите заново.")
    return sessions


@auth_router.post("/desktop/authorize")
async def authorize_desktop(
    body: DesktopAuthorizeRequest, request: Request, db: AsyncSession = Depends(get_db)
):
    if request.headers.get("origin") != FRONTEND_URL:
        raise HTTPException(403, "Недопустимый источник запроса")
    user_id, browser_id = access_identity(request.cookies.get("access_token"))
    if user_id != body.expected_user_id:
        raise HTTPException(409, "Аккаунт изменился. Обновите страницу, чтобы продолжить.")
    user = await lock_desktop_user(db, user_id)
    now = datetime.utcnow()
    sessions = await desktop_sessions(db, user.id, browser_id, now)
    allowed_replacement = None
    if len(sessions) >= MAX_ACTIVE_SESSIONS:
        if not any(s.id == body.kick_session_id for s in sessions):
            return session_limit_response(sessions, browser_id)
        allowed_replacement = body.kick_session_id
    code = secrets.token_urlsafe(32)
    db.add(
        DesktopAuthGrant(
            code_digest=digest_token(code),
            user_id=user.id,
            browser_session_id=browser_id,
            kick_session_id=allowed_replacement,
            port=body.port,
            code_challenge=body.code_challenge,
            expires_at=now + timedelta(seconds=DESKTOP_CODE_TTL_SECONDS),
        )
    )
    await db.commit()
    return {"status": "authorized", "code": code}


@auth_router.post("/desktop/exchange")
async def exchange_desktop(
    body: DesktopExchangeRequest, request: Request, db: AsyncSession = Depends(get_db)
):
    code_digest = digest_token(body.code)
    code_query = select(DesktopAuthGrant).where(DesktopAuthGrant.code_digest == code_digest)
    user_id = await db.scalar(
        select(DesktopAuthGrant.user_id).where(DesktopAuthGrant.code_digest == code_digest)
    )
    invalid_code = HTTPException(401, "Код входа недействителен или истёк.")
    if user_id is None:
        raise invalid_code
    user = await lock_desktop_user(db, user_id)
    grant = await db.scalar(code_query.with_for_update())
    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(body.code_verifier.encode("ascii")).digest()
    ).decode("ascii").rstrip("=")
    if (
        grant is None
        or grant.port != body.port
        or not secrets.compare_digest(grant.code_challenge, challenge)
    ):
        raise invalid_code
    now = datetime.utcnow()
    sessions = await desktop_sessions(db, user.id, grant.browser_session_id, now)
    now = datetime.utcnow()
    if grant.expires_at <= now:
        raise invalid_code
    if len(sessions) >= MAX_ACTIVE_SESSIONS:
        selected = next((s for s in sessions if s.id == grant.kick_session_id), None)
        if selected is None:
            await db.delete(grant)
            await db.commit()
            raise HTTPException(409, "Список сессий изменился. Начните вход в агент заново.")
        await db.delete(selected)
    access_token = stage_session(db, user, request, now, "desktop")
    await db.delete(grant)
    add_audit(db, request, user.id, "desktop_login_success")
    await db.commit()
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    }


@auth_router.post("/change-password")
async def change_password(
    req_data: ChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_authenticated_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(User)
        .where(User.id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    user = result.scalar_one()
    if not await asyncio.to_thread(
        verify_password, req_data.old_password, user.hashed_password
    ):
        raise HTTPException(400, "Старый пароль введен неверно.")
    validate_password_strength(req_data.new_password)
    if req_data.old_password == req_data.new_password:
        raise HTTPException(400, "Новый пароль должен отличаться от текущего")
    user.hashed_password = await asyncio.to_thread(
        get_password_hash, req_data.new_password
    )
    user.is_temporary_password = False
    bearer = request.headers.get("authorization", "").split(" ", 1)
    token = bearer[1] if len(bearer) == 2 else request.cookies.get("access_token", "")
    session_id = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])["session_id"]
    await db.execute(
        delete(UserSession).where(
            UserSession.user_id == user.id, UserSession.id != session_id
        )
    )
    await db.execute(delete(AuthCode).where(AuthCode.user_id == user.id))
    await db.execute(delete(DesktopAuthGrant).where(DesktopAuthGrant.user_id == user.id))
    await db.execute(delete(TrustedBrowser).where(TrustedBrowser.user_id == user.id))
    add_audit(db, request, user.id, "password_changed")
    await db.commit()
    clear_trusted_browser_cookie(response, user.id)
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
            payload = jwt.decode(
                token, SECRET_KEY, algorithms=[ALGORITHM], options={"verify_exp": False}
            )
            session_id = payload.get("session_id")
            user_id = payload.get("sub")
            if session_id and user_id and payload.get("status") != "awaiting_2fa":
                result = await db.execute(
                    delete(UserSession).where(
                        UserSession.id == session_id, UserSession.user_id == user_id
                    )
                )
                if result.rowcount:
                    add_audit(db, request, user_id, "logout")
                await db.commit()
        except JWTError:
            pass

    clear_auth_cookie(response)
    return {"status": "logged_out"}


@auth_router.get("/me")
async def get_me(current_user: User = Depends(get_authenticated_user)):
    expiration = current_user.subscription_expires_at
    return {
        "status": "authenticated",
        "user_id": str(current_user.id),
        "is_temporary_password": current_user.is_temporary_password,
        "email": current_user.email,
        "can_register_accounts": can_register_accounts(current_user),
        "subscription_expires_at": (
            expiration.replace(tzinfo=timezone.utc).isoformat()
            if expiration is not None
            else None
        ),
    }


@auth_router.delete("/me")
async def delete_account(
    request: Request,
    response: Response,
    current_user: User = Depends(get_authenticated_user),
    db: AsyncSession = Depends(get_db),
    expected_user_id: Optional[str] = Header(None, alias="X-Expected-User-Id"),
):
    user_id = current_user.id
    if expected_user_id is not None and expected_user_id != user_id:
        raise HTTPException(409, "Аккаунт в текущей сессии изменился. Обновите страницу.")
    is_active = await db.scalar(
        select(User.is_active).where(User.id == user_id).with_for_update()
    )
    if not is_active:
        raise HTTPException(401, "Сессия истекла. Войдите заново.")
    await db.execute(
        update(Job)
        .where(Job.user_id == user_id)
        .values(encrypted_result=None, status="anonymized")
    )
    await db.execute(delete(UserSession).where(UserSession.user_id == user_id))
    await db.execute(delete(DesktopAuthGrant).where(DesktopAuthGrant.user_id == user_id))
    await db.execute(
        delete(TrustedBrowser).where(TrustedBrowser.user_id == user_id)
    )
    await db.execute(
        update(User)
        .where(User.id == user_id)
        .values(
            full_name="Удаленный пользователь",
            phone_number=None,
            specialization=None,
            is_active=False,
            email=f"deleted_{uuid.uuid4()}@deleted.dictum.kz",
        )
    )
    add_audit(db, request, user_id, "account_deleted")
    await db.commit()
    clear_auth_cookie(response)
    clear_trusted_browser_cookie(response, user_id)
    return {"status": "account_deleted"}
