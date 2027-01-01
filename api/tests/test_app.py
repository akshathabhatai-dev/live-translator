import base64
import io
import json
import logging
import math
import wave
from array import array
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import LANGUAGES, Settings
from app.limits import RateLimit
from app.main import create_app
from app.openrouter import OpenRouter

KEY = "test-key"
URL = "/api/translate?source=en&target=hi"
WAV = {"content-type": "audio/wav"}
Handler = Callable[[httpx.Request], httpx.Response]


def recording(seconds: float = 1, rate: int = 16_000, channels: int = 1, peak: int = 8000) -> bytes:
    samples = array(
        "h", (int(peak * math.sin(i / 6)) for i in range(int(seconds * rate) * channels))
    )
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(channels)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(samples.tobytes())
    return out.getvalue()


class Fake:
    """Stands in for OpenRouter and remembers what it was asked."""

    def __init__(self, **replies: httpx.Response | Exception) -> None:
        self.replies = replies
        self.lookups: list[str] = []
        self.calls: list[tuple[str, dict[str, Any], httpx.Headers]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        step = request.url.path.rsplit("/", 1)[-1]
        if step == "generation":
            self.lookups.append(request.url.params["id"])
            ready = len(self.lookups) >= 3
            cost = httpx.Response(200, json={"data": {"total_cost": 0.002}})
            return self.replies.get(step) or (cost if ready else httpx.Response(404))  # type: ignore[return-value]
        self.calls.append((step, json.loads(request.content), request.headers))
        reply = self.replies.get(step)
        if isinstance(reply, Exception):
            raise reply
        if reply is not None:
            return reply
        if step == "transcriptions":
            return httpx.Response(200, json={"text": " Good morning ", "usage": {"cost": 0.0001}})
        if step == "completions":
            usage = {"cost": 0.0005, "prompt_tokens": 170, "completion_tokens": 9}
            choices = [{"message": {"content": "सुप्रभात"}}]
            return httpx.Response(200, json={"choices": choices, "usage": usage})
        return httpx.Response(200, content=b"RIFFvoice", headers={"x-generation-id": "gen-1"})


def client(fake: Handler, ui: Path = Path("/none"), **changes: Any) -> TestClient:
    values: dict[str, Any] = {
        "api_key": KEY,
        "base_url": "https://openrouter.test/api/v1",
        "transcribe_model": "stt",
        "translate_model": "chat",
        "translate_effort": "minimal",
        "speech_model": "tts",
        "speech_voice": "Kore",
        "speech_format": "wav",
        "turns_per_minute": 20,
        "allowed_hosts": ("testserver",),
    }
    return TestClient(create_app(Settings(**values | changes), httpx.MockTransport(fake), ui))


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(OpenRouter, "cost_wait", 0)


def events(response: httpx.Response) -> list[dict[str, Any]]:
    assert response.status_code == 200, response.text
    return [json.loads(part[6:]) for part in response.text.split("\n\n") if part]


def test_turn_returns_captions_then_speech() -> None:
    fake = Fake()
    response = client(fake).post(URL, content=recording(), headers=WAV)
    transcript, translation, speech, cost = events(response)
    assert (transcript["type"], transcript["text"]) == ("transcript", "Good morning")
    assert (translation["type"], translation["text"]) == ("translation", "सुप्रभात")
    assert base64.b64decode(speech["audio"]) == b"RIFFvoice"
    assert speech["mime"] == "audio/wav"
    assert all(isinstance(e["ms"], int) for e in (transcript, translation, speech))
    assert transcript["cost"] == 0.0001
    assert [translation[k] for k in ("cost", "tokensIn", "tokensOut")] == [0.0005, 170, 9]
    # Published late, so it was asked for until it appeared.
    assert cost == {"type": "cost", "cost": 0.002}
    assert fake.lookups == ["gen-1"] * 3
    # Compressing the stream would hold captions back.
    assert "content-encoding" not in response.headers


def test_openrouter_receives_the_right_requests() -> None:
    fake = Fake()
    wav = recording()
    client(fake).post(URL, content=wav, headers=WAV)
    (_, stt, headers), (_, chat, _), (_, tts, _) = fake.calls
    assert headers["authorization"] == f"Bearer {KEY}"
    assert base64.b64decode(stt["input_audio"]["data"]) == wav
    assert (stt["model"], stt["language"]) == ("stt", "en")
    assert chat["model"] == "chat"
    prompt = chat["messages"][0]["content"]
    assert "said in English" in prompt
    assert "same thing in Hindi" in prompt
    assert "Keep who is who" in prompt
    assert chat["messages"][1] == {"role": "user", "content": "Good morning"}
    assert tts == {"model": "tts", "input": "सुप्रभात", "voice": "Kore", "response_format": "wav"}


@pytest.mark.parametrize(
    "url",
    [
        "/api/translate?source=xx&target=hi",
        "/api/translate?source=en&target=",
        "/api/translate?source=en&target=en",
        "/api/translate?source=en",
        "/api/translate?source=en&target=%3Cscript%3E",
    ],
)
def test_bad_languages_are_refused(url: str) -> None:
    fake = Fake()
    assert client(fake).post(url, content=recording(), headers=WAV).status_code == 422
    assert not fake.calls


@pytest.mark.parametrize(
    ("body", "status", "message"),
    [
        (b"", 422, "not a valid WAV"),
        (b"<script>alert(1)</script>", 422, "not a valid WAV"),
        (recording()[:30], 422, "not a valid WAV"),
        (recording(rate=44_100), 422, "16 kHz mono"),
        (recording(channels=2), 422, "16 kHz mono"),
        (recording(0.29), 422, "too short"),
        (recording(0), 422, "too short"),
        (recording(peak=100), 422, "No speech heard"),
        (recording(30.51), 422, "under 30 seconds"),
        (recording(32), 413, "under 30 seconds"),
    ],
)
def test_bad_recordings_cost_nothing(body: bytes, status: int, message: str) -> None:
    fake = Fake()
    response = client(fake).post(URL, content=body, headers=WAV)
    assert response.status_code == status
    assert message in response.json()["detail"]
    assert not fake.calls


@pytest.mark.parametrize("seconds", [0.3, 30])
def test_recordings_at_the_limits_are_accepted(seconds: float) -> None:
    response = client(Fake()).post(URL, content=recording(seconds), headers=WAV)
    assert len(events(response)) == 4


@pytest.mark.parametrize("kind", ["text/plain", "application/x-www-form-urlencoded", ""])
def test_types_another_website_could_send_are_refused(kind: str) -> None:
    response = client(Fake()).post(URL, content=recording(), headers={"content-type": kind})
    assert response.status_code == 415


def test_missing_key_is_explained() -> None:
    fake = Fake()
    app = client(fake, api_key="")
    assert app.get("/api/config").json()["ready"] is False
    response = app.post(URL, content=recording(), headers=WAV)
    assert response.status_code == 503
    assert "OPENROUTER_API_KEY" in response.json()["detail"]
    assert not fake.calls


def test_rate_limit_stops_paid_calls() -> None:
    fake = Fake()
    app = client(fake, turns_per_minute=1)
    assert app.post(URL, content=recording(), headers=WAV).status_code == 200
    assert app.post(URL, content=recording(), headers=WAV).status_code == 429
    assert len(fake.calls) == 3


def test_rate_limit_recovers_after_a_minute() -> None:
    now = 0.0
    limit = RateLimit(2, lambda: now)
    assert [limit.allow() for _ in range(3)] == [True, True, False]
    now = 60.0
    assert limit.allow()


@pytest.mark.parametrize(
    ("reply", "message"),
    [
        (httpx.Response(401, text="secret detail"), "rejected the API key"),
        (httpx.Response(402), "out of credit"),
        (httpx.Response(403), "blocks one of the models"),
        (httpx.Response(429), "busy"),
        (httpx.Response(500), "error 500"),
        (httpx.ReadTimeout("slow"), "took too long"),
        (httpx.ConnectError("down"), "Could not reach"),
        (httpx.Response(200, text="not json"), "could not use"),
        (httpx.Response(200, json={"text": None}), "could not use"),
        (httpx.Response(200, json={"text": "  "}), "No speech heard"),
    ],
)
def test_transcription_failures_are_explained(
    reply: httpx.Response | Exception, message: str
) -> None:
    fake = Fake(transcriptions=reply)
    (only,) = events(client(fake).post(URL, content=recording(), headers=WAV))
    assert only["type"] == "error"
    assert message in only["message"]
    assert "secret detail" not in only["message"]
    assert len(fake.calls) == 1


def test_captions_survive_when_the_voice_fails() -> None:
    fake = Fake(speech=httpx.Response(500))
    result = events(client(fake).post(URL, content=recording(), headers=WAV))
    assert [e["type"] for e in result] == ["transcript", "translation", "error"]


@pytest.mark.parametrize("content", [None, ""])
def test_empty_translation_is_an_error(content: str | None) -> None:
    fake = Fake(
        completions=httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
    )
    result = events(client(fake).post(URL, content=recording(), headers=WAV))
    assert [e["type"] for e in result] == ["transcript", "error"]


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(404),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"data": {"total_cost": "<b>free</b>"}}),
    ],
)
def test_an_unknown_cost_never_spoils_the_turn(reply: httpx.Response) -> None:
    fake = Fake(generation=reply)
    *_, speech, cost = events(client(fake).post(URL, content=recording(), headers=WAV))
    assert speech["type"] == "speech"
    assert cost == {"type": "cost", "cost": None}
    assert len(fake.lookups) <= OpenRouter.cost_tries


def test_speech_and_key_are_never_logged(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG, logger="translator")
    fake = Fake(speech=httpx.Response(500, text="echo सुप्रभात"))
    client(fake).post(URL, content=recording(), headers=WAV)
    assert "/audio/speech returned 500" in caplog.text
    for private in ("Good morning", "सुप्रभात", KEY):
        assert private not in caplog.text


def test_config_lists_languages_without_the_key() -> None:
    response = client(Fake()).get("/api/config")
    assert [item["code"] for item in response.json()["languages"]] == list(LANGUAGES)
    assert response.json()["models"] == ["stt", "chat", "tts"]
    assert KEY not in response.text
    assert response.headers["cache-control"] == "no-store"


def test_key_is_hidden_when_settings_are_printed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENROUTER_API_KEY", KEY)
    assert KEY not in repr(Settings.from_env())


def test_unknown_speech_format_stops_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPEECH_FORMAT", "pcm")
    with pytest.raises(ValueError, match="wav or mp3"):
        Settings.from_env()


def test_unknown_host_is_refused() -> None:
    response = client(Fake()).get("/api/config", headers={"host": "evil.example"})
    assert response.status_code == 400


def test_pages_have_security_and_cache_headers(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<h1>Hi</h1>")
    (tmp_path / "assets" / "app-1a2b.js").write_text("1")
    app = client(Fake(), tmp_path)
    page = app.get("/")
    assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
    assert page.headers["x-content-type-options"] == "nosniff"
    assert page.headers["cache-control"] == "no-cache"
    assert "immutable" in app.get("/assets/app-1a2b.js").headers["cache-control"]
    missing = app.get("/assets/gone.js")
    assert missing.status_code == 404
    assert missing.headers["cache-control"] == "no-cache"
