"""Unit tests for auth.py (password hashing, validation, JWT tokens, lockout)."""
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from jose import jwt

import auth
from database import LoginAttempt


# --- password hashing ---------------------------------------------------

def test_password_hash_roundtrip():
    hashed = auth.get_password_hash("Sup3rSecret!")
    assert hashed != "Sup3rSecret!"
    assert auth.verify_password("Sup3rSecret!", hashed) is True


def test_password_hash_is_salted():
    # bcrypt uses a random salt, so hashing the same password twice differs.
    assert auth.get_password_hash("Sup3rSecret!") != auth.get_password_hash("Sup3rSecret!")


def test_verify_password_rejects_wrong_password():
    hashed = auth.get_password_hash("Sup3rSecret!")
    assert auth.verify_password("wrong-password", hashed) is False


# --- password strength policy -------------------------------------------

def test_validate_password_strength_accepts_valid():
    # Should not raise for a compliant password.
    auth.validate_password_strength("Abcdef1!")


@pytest.mark.parametrize(
    "bad_password",
    [
        "Ab1!",            # too short (< 8)
        "abcdefg1!",       # no uppercase
        "ABCDEFG1!",       # no lowercase
        "Abcdefgh!",       # no digit
        "Abcdefg1",        # no special character
    ],
)
def test_validate_password_strength_rejects_invalid(bad_password):
    with pytest.raises(HTTPException) as exc_info:
        auth.validate_password_strength(bad_password)
    assert exc_info.value.status_code == 400


# --- access token creation / decoding -----------------------------------

def test_create_access_token_contains_claims_and_session_id():
    token = auth.create_access_token({"sub": "user-123"})
    payload = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert payload["sub"] == "user-123"
    assert "session_id" in payload
    assert "exp" in payload


def test_create_access_token_default_expiry_is_15_minutes():
    before = datetime.utcnow()
    token = auth.create_access_token({"sub": "u"})
    payload = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    exp = datetime.utcfromtimestamp(payload["exp"])
    delta = exp - before
    assert timedelta(minutes=14) < delta <= timedelta(minutes=16)


def test_create_access_token_honors_custom_expiry():
    token = auth.create_access_token({"sub": "u"}, expires_delta=timedelta(hours=12))
    payload = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    exp = datetime.utcfromtimestamp(payload["exp"])
    delta = exp - datetime.utcnow()
    assert timedelta(hours=11) < delta <= timedelta(hours=12, minutes=1)


def test_each_access_token_gets_unique_session_id():
    p1 = jwt.decode(auth.create_access_token({"sub": "u"}), auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    p2 = jwt.decode(auth.create_access_token({"sub": "u"}), auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert p1["session_id"] != p2["session_id"]


def test_create_pre_auth_token_marks_awaiting_2fa():
    token = auth.create_pre_auth_token("user-42")
    payload = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert payload["sub"] == "user-42"
    assert payload["status"] == "awaiting_2fa"
    exp = datetime.utcfromtimestamp(payload["exp"])
    delta = exp - datetime.utcnow()
    assert delta <= timedelta(minutes=auth.PRE_AUTH_TOKEN_MINUTES)


# --- 2FA code generation -------------------------------------------------

def test_generate_2fa_code_is_six_digits():
    for _ in range(100):
        code = auth.generate_2fa_code()
        assert len(code) == 6
        assert code.isdigit()
        assert 0 <= int(code) <= 999999


# --- account lockout helper ----------------------------------------------

def test_ensure_not_locked_allows_none():
    auth.ensure_not_locked(None)  # no exception


def test_ensure_not_locked_allows_expired_lock():
    attempt = LoginAttempt(user_id="u", attempts=5,
                           locked_until=datetime.utcnow() - timedelta(minutes=1))
    auth.ensure_not_locked(attempt)  # lock in the past -> allowed


def test_ensure_not_locked_allows_attempt_without_lock():
    attempt = LoginAttempt(user_id="u", attempts=2, locked_until=None)
    auth.ensure_not_locked(attempt)  # no exception


def test_ensure_not_locked_raises_when_locked():
    attempt = LoginAttempt(user_id="u", attempts=5,
                           locked_until=datetime.utcnow() + timedelta(minutes=10))
    with pytest.raises(HTTPException) as exc_info:
        auth.ensure_not_locked(attempt)
    assert exc_info.value.status_code == 423


# --- failed-attempt bookkeeping (async, mocked DB) -----------------------

def _mock_db_returning(scalar_value):
    """Build an AsyncMock DB session whose execute() yields scalar_value."""
    db = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = scalar_value
    db.execute.return_value = result
    db.add = MagicMock()
    return db


async def test_record_failed_attempt_creates_row_when_absent():
    db = _mock_db_returning(None)
    await auth.record_failed_attempt(db, "user-1")
    db.add.assert_called_once()
    added = db.add.call_args.args[0]
    assert isinstance(added, LoginAttempt)
    assert added.attempts == 1
    db.commit.assert_awaited()


async def test_record_failed_attempt_increments_existing():
    attempt = LoginAttempt(user_id="user-1", attempts=1, last_attempt=datetime.utcnow())
    db = _mock_db_returning(attempt)
    await auth.record_failed_attempt(db, "user-1")
    assert attempt.attempts == 2
    assert attempt.locked_until is None


async def test_record_failed_attempt_locks_after_max():
    attempt = LoginAttempt(user_id="user-1",
                           attempts=auth.MAX_FAILED_ATTEMPTS - 1,
                           last_attempt=datetime.utcnow())
    db = _mock_db_returning(attempt)
    await auth.record_failed_attempt(db, "user-1")
    assert attempt.attempts == auth.MAX_FAILED_ATTEMPTS
    assert attempt.locked_until is not None
    assert attempt.locked_until > datetime.utcnow()


async def test_record_failed_attempt_resets_expired_lock():
    attempt = LoginAttempt(user_id="user-1", attempts=5,
                           last_attempt=datetime.utcnow() - timedelta(minutes=30),
                           locked_until=datetime.utcnow() - timedelta(minutes=1))
    db = _mock_db_returning(attempt)
    await auth.record_failed_attempt(db, "user-1")
    assert attempt.attempts == 1
    assert attempt.locked_until is None


async def test_reset_login_attempts_commits():
    db = AsyncMock()
    await auth.reset_login_attempts(db, "user-1")
    db.execute.assert_awaited_once()
    db.commit.assert_awaited_once()
