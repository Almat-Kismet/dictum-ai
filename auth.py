import os
import re
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, update
from passlib.context import CryptContext
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr

from database import get_db, User, Clinic

SECRET_KEY = os.getenv("JWT_SECRET", "super_secret_fallback_key")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 12  

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

auth_router = APIRouter(prefix="/auth", tags=["Authentication"])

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
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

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
        user_id: str = payload.get("sub")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid token structure")
    except JWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {str(e)}")
        
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return user

@auth_router.post("/register")
async def register_user(user_data: UserCreate, response: Response, db: AsyncSession = Depends(get_db)):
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

    access_token = create_access_token(
        data={"sub": str(new_user.id), "role": new_user.role, "clinic_id": new_user.clinic_id}, 
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    response.set_cookie(
        key="access_token", value=access_token, httponly=True, secure=True, samesite="none",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60
    )
    return {"status": "success", "user_id": str(new_user.id), "role": new_user.role, "access_token": access_token}

@auth_router.post("/login")
async def login(response: Response, form_data: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == form_data.username))
    user = result.scalar_one_or_none()
    
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
        
    access_token = create_access_token(
        data={"sub": str(user.id), "role": user.role, "clinic_id": user.clinic_id}, 
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    response.set_cookie(
        key="access_token", value=access_token, httponly=True, secure=True, samesite="none",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60
    )
    
    # ПРОВЕРКА: Извлекаем реальное состояние флага из БД
    is_temp = getattr(user, 'is_temporary_password', False)
    
    return {
        "status": "success", 
        "user_id": str(user.id), 
        "role": user.role, 
        "access_token": access_token,
        "is_temporary": is_temp
    }

@auth_router.post("/change-password")
async def change_password(req_data: ChangePasswordRequest, current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if not verify_password(req_data.old_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Старый пароль введен неверно.")
    
    validate_password_strength(req_data.new_password)
    
    new_hashed = get_password_hash(req_data.new_password)
    await db.execute(
        update(User).where(User.id == current_user.id).values(hashed_password=new_hashed, is_temporary_password=False)
    )
    await db.commit()
    return {"status": "success", "detail": "Пароль успешно изменен."}

# ИСПРАВЛЕНО: Теперь эндпоинт называется /subscription_status (через нижнее подчеркивание как в HTML)
# и возвращает "status": "active" / "expired" для легкой обработки на фронтенде
@auth_router.get("/subscription_status")
async def get_subscription_status(current_user: User = Depends(get_current_user)):
    if not current_user.subscription_expires_at:
        return {"status": "expired", "expires_at": None}
    
    is_active = current_user.subscription_expires_at > datetime.utcnow()
    return {
        "status": "active" if is_active else "expired", 
        "expires_at": current_user.subscription_expires_at.isoformat()
    }

@auth_router.post("/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", secure=True, samesite="none")
    return {"status": "logged_out"}

@auth_router.delete("/me")
async def delete_account(response: Response, current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(User).where(User.id == current_user.id))
    await db.commit()
    response.delete_cookie("access_token", secure=True, samesite="none")
    return {"status": "account_deleted"}