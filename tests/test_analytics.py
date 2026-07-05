"""Unit tests for analytics.py (Mixpanel event forwarding)."""
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import analytics


class _FakeAsyncClient:
    """Minimal async context-manager stand-in for httpx.AsyncClient."""

    def __init__(self, post_mock, **kwargs):
        self._post = post_mock
        self.init_kwargs = kwargs

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, json):
        return await self._post(url, json)


# --- CustomEventPayload schema ------------------------------------------

def test_custom_event_payload_defaults_properties_to_empty_dict():
    payload = analytics.CustomEventPayload(event_name="Test", user_id="u1")
    assert payload.properties == {}


def test_custom_event_payload_keeps_properties():
    payload = analytics.CustomEventPayload(
        event_name="Test", user_id="u1", properties={"a": 1}
    )
    assert payload.properties == {"a": 1}


# --- send_to_mixpanel ----------------------------------------------------

async def test_send_to_mixpanel_noop_without_token(monkeypatch):
    monkeypatch.setattr(analytics, "MIXPANEL_TOKEN", None)
    with patch.object(analytics.httpx, "AsyncClient") as client_cls:
        await analytics.send_to_mixpanel("Evt", "user-1")
    client_cls.assert_not_called()


async def test_send_to_mixpanel_posts_expected_payload(monkeypatch):
    monkeypatch.setattr(analytics, "MIXPANEL_TOKEN", "tok-123")
    response = MagicMock()
    response.raise_for_status = MagicMock()
    post_mock = AsyncMock(return_value=response)

    def factory(**kwargs):
        return _FakeAsyncClient(post_mock, **kwargs)

    with patch.object(analytics.httpx, "AsyncClient", side_effect=factory):
        await analytics.send_to_mixpanel("Evt", "user-1", {"foo": "bar"})

    post_mock.assert_awaited_once()
    url, sent = post_mock.await_args.args
    assert url == "https://api.mixpanel.com/track"
    assert sent["event"] == "Evt"
    assert sent["properties"]["distinct_id"] == "user-1"
    assert sent["properties"]["token"] == "tok-123"
    assert sent["properties"]["foo"] == "bar"


async def test_send_to_mixpanel_swallows_http_errors(monkeypatch):
    monkeypatch.setattr(analytics, "MIXPANEL_TOKEN", "tok-123")
    post_mock = AsyncMock(side_effect=RuntimeError("network down"))

    def factory(**kwargs):
        return _FakeAsyncClient(post_mock, **kwargs)

    with patch.object(analytics.httpx, "AsyncClient", side_effect=factory):
        # Should not raise despite the underlying failure.
        await analytics.send_to_mixpanel("Evt", "user-1")


# --- typed tracking helpers ---------------------------------------------

async def test_track_scribe_success_rounds_and_forwards():
    with patch.object(analytics, "send_to_mixpanel", new=AsyncMock()) as send:
        await analytics.track_scribe_success("user-1", 42.7, 3500, 1.2345)
    send.assert_awaited_once()
    kwargs = send.await_args.kwargs
    assert kwargs["event_name"] == "Scribe Success"
    assert kwargs["distinct_id"] == "user-1"
    assert kwargs["properties"]["duration"] == 43
    assert kwargs["properties"]["processing_sec"] == 3.5
    assert kwargs["properties"]["file_size_mb"] == 1.23


async def test_track_result_retrieved_forwards_job_id():
    with patch.object(analytics, "send_to_mixpanel", new=AsyncMock()) as send:
        await analytics.track_result_retrieved("user-1", "job-9")
    send.assert_awaited_once()
    kwargs = send.await_args.kwargs
    assert kwargs["event_name"] == "Result Retrieved"
    assert kwargs["distinct_id"] == "user-1"
    assert kwargs["properties"]["job_id"] == "job-9"
