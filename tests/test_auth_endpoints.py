"""Unit tests for auth.py dependency/endpoint logic (get_current_user, etc.)."""
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from jose import jwt

import auth


def _token(claims, minutes=15):
    data = {**claims, "exp": datetime.utcnow() + timedelta(minutes=minutes)}
    return jwt.encode(data, auth.SECRET_KEY, algorithm=auth.ALGORITHM)


def _request_without_cookie():
    request = MagicMock()
    request.cookies = {}
    return request


def _db_with_sequential_scalars(*values):
    """AsyncMock DB whose successive execute() calls return the given scalars."""
    db = AsyncMock()
    results = []
    for v in values:
        r = MagicMock()
        r.scalar_one_or_none.return_value = v
        results.append(r)
    db.execute.side_effect = results
    return db


async def test_get_current_user_missing_token_raises_401():
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), None, AsyncMock())
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_pre_auth_token():
    token = _token({"sub": "u1", "status": "awaiting_2fa", "session_id": "s1"})
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), token, AsyncMock())
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_token_without_sub():
    token = _token({"session_id": "s1"})
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), token, AsyncMock())
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_token_without_session_id():
    token = _token({"sub": "u1"})
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), token, AsyncMock())
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_malformed_token():
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), "not-a-jwt", AsyncMock())
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_unknown_session():
    token = _token({"sub": "u1", "session_id": "s1"})
    db = _db_with_sequential_scalars(None)  # session lookup returns None
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), token, db)
    assert exc_info.value.status_code == 401


async def test_get_current_user_rejects_inactive_user():
    token = _token({"sub": "u1", "session_id": "s1"})
    session = MagicMock()
    user = MagicMock()
    user.is_active = False
    db = _db_with_sequential_scalars(session, user)
    with pytest.raises(HTTPException) as exc_info:
        await auth.get_current_user(_request_without_cookie(), token, db)
    assert exc_info.value.status_code == 401


async def test_get_current_user_returns_active_user():
    token = _token({"sub": "u1", "session_id": "s1"})
    session = MagicMock()
    user = MagicMock()
    user.is_active = True
    db = _db_with_sequential_scalars(session, user)
    result = await auth.get_current_user(_request_without_cookie(), token, db)
    assert result is user


async def test_get_current_user_reads_token_from_cookie():
    token = _token({"sub": "u1", "session_id": "s1"})
    request = MagicMock()
    request.cookies = {"access_token": token}
    session = MagicMock()
    user = MagicMock()
    user.is_active = True
    db = _db_with_sequential_scalars(session, user)
    result = await auth.get_current_user(request, None, db)
    assert result is user


# --- subscription status ------------------------------------------------

async def test_subscription_status_expired_when_unset():
    user = MagicMock()
    user.subscription_expires_at = None
    assert await auth.get_subscription_status(user) == {"status": "expired"}


async def test_subscription_status_active_when_future():
    user = MagicMock()
    user.subscription_expires_at = datetime.utcnow() + timedelta(days=1)
    assert await auth.get_subscription_status(user) == {"status": "active"}


async def test_subscription_status_expired_when_past():
    user = MagicMock()
    user.subscription_expires_at = datetime.utcnow() - timedelta(days=1)
    assert await auth.get_subscription_status(user) == {"status": "expired"}
