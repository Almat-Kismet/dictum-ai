"""Unit tests for audit.py (audit event endpoint logic)."""
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

import audit


def _make_user():
    user = MagicMock()
    user.id = "user-1"
    return user


async def test_log_audit_event_rejects_unknown_action():
    payload = audit.AuditEventPayload(action="not_a_real_action")
    with pytest.raises(HTTPException) as exc_info:
        await audit.log_audit_event(payload, MagicMock(), _make_user(), AsyncMock())
    assert exc_info.value.status_code == 400


@pytest.mark.parametrize("action", sorted(audit.ALLOWED_ACTIONS))
async def test_log_audit_event_accepts_allowed_actions(action):
    payload = audit.AuditEventPayload(action=action, job_id="job-1", details="d")
    db = AsyncMock()
    request = MagicMock()
    with patch.object(audit, "create_audit_log", new=AsyncMock()) as create:
        result = await audit.log_audit_event(payload, request, _make_user(), db)
    assert result == {"status": "logged"}
    create.assert_awaited_once()
    # user id is forwarded as a string
    assert create.await_args.args[2] == "user-1"
    assert create.await_args.args[3] == action


async def test_log_audit_event_forwards_job_id_and_details():
    payload = audit.AuditEventPayload(action="text_copied", job_id="job-9", details="info")
    with patch.object(audit, "create_audit_log", new=AsyncMock()) as create:
        await audit.log_audit_event(payload, MagicMock(), _make_user(), AsyncMock())
    assert create.await_args.kwargs["job_id"] == "job-9"
    assert create.await_args.kwargs["details"] == "info"


def test_audit_payload_optional_fields_default_to_none():
    payload = audit.AuditEventPayload(action="text_copied")
    assert payload.job_id is None
    assert payload.details is None


def test_allowed_actions_are_expected_set():
    assert audit.ALLOWED_ACTIONS == {
        "audio_paused",
        "audio_deleted_before_upload",
        "text_copied",
        "text_edited",
        "prompt_changed",
    }
