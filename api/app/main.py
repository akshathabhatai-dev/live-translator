"""Live translator: one recording in, captions and spoken translation out."""

import base64
import json
import logging
import time
from collections.abc import AsyncIterator, Awaitable, MutableMapping
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from .audio import MAX_BYTES, MAX_SECONDS, AudioError, check_recording
from .config import LANGUAGES, Language, Settings
from .limits import RateLimit
from .openrouter import OpenRouter, OpenRouterError

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
# httpx logs each address it calls, which is noise here.
logging.getLogger("httpx").setLevel(logging.WARNING)

UI_FOLDER = Path(__file__).parent.parent / "ui"

SECURITY_HEADERS = {
    "content-security-policy": (
        "default-src 'self'; media-src 'self' blob:; img-src 'self' data:; object-src 'none'; "
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    ),
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "microphone=(self), camera=(), geolocation=()",
}


class Headers:
    """Adds security headers, and caching that suits each kind of file."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope["path"]

        async def send_with_headers(message: MutableMapping[str, Any]) -> None:
            if message["type"] == "http.response.start":
                extra = dict(SECURITY_HEADERS)
                if path.startswith("/api/"):
                    extra["cache-control"] = "no-store"
                elif path.startswith("/assets/") and message["status"] == 200:
                    extra["cache-control"] = "public, max-age=31536000, immutable"
                else:
                    extra["cache-control"] = "no-cache"
                message["headers"] = [
                    *message["headers"],
                    *((name.encode(), value.encode()) for name, value in extra.items()),
                ]
            await send(message)

        await self.app(scope, receive, send_with_headers)


async def read_body(request: Request) -> bytes:
    """Stops reading at the limit, whatever Content-Length claims."""
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BYTES:
            raise HTTPException(413, f"Keep each turn under {MAX_SECONDS} seconds.")
    return bytes(body)


def pick_language(code: str) -> Language:
    if code not in LANGUAGES:
        raise HTTPException(422, "Choose a language from the list.")
    return LANGUAGES[code]


def event(kind: str, **data: Any) -> str:
    return f"data: {json.dumps({'type': kind, **data}, ensure_ascii=False)}\n\n"


async def timed[T](call: Awaitable[T]) -> tuple[T, int]:
    start = time.perf_counter()
    result = await call
    return result, round((time.perf_counter() - start) * 1000)


async def run_turn(
    client: OpenRouter, wav: bytes, source: Language, target: Language, audio_type: str
) -> AsyncIterator[str]:
    """Sends each result as soon as it exists, so captions show before the voice is ready."""
    try:
        heard, ms = await timed(client.transcribe(wav, source))
        if not heard.text:
            yield event("error", message="No speech heard. Try again a little closer.")
            return
        yield event("transcript", text=heard.text, ms=ms, cost=heard.cost)

        translation, ms = await timed(client.translate(heard.text, source, target))
        if not translation.text:
            yield event("error", message="No translation came back. Try again.")
            return
        yield event(
            "translation",
            text=translation.text,
            ms=ms,
            cost=translation.cost,
            tokensIn=translation.tokens_in,
            tokensOut=translation.tokens_out,
        )

        speech, ms = await timed(client.speak(translation.text))
        audio = base64.b64encode(speech.audio).decode()
        yield event("speech", audio=audio, mime=audio_type, ms=ms)
        yield event("cost", cost=await client.speech_cost(speech))
    except OpenRouterError as error:
        yield event("error", message=str(error))


def create_app(
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
    ui_folder: Path = UI_FOLDER,
) -> FastAPI:
    client = OpenRouter(settings, transport)
    limit = RateLimit(settings.turns_per_minute)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await client.close()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    # Leaves text/event-stream alone, so results are not held back.
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    # Stops other websites reaching this local app through a DNS trick.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(settings.allowed_hosts))
    app.add_middleware(Headers)

    @app.get("/api/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/config")
    async def config() -> dict[str, Any]:
        return {
            "ready": bool(settings.api_key),
            "maxSeconds": MAX_SECONDS,
            "models": [
                settings.transcribe_model,
                settings.translate_model,
                settings.speech_model,
            ],
            "languages": [asdict(language) for language in LANGUAGES.values()],
        }

    @app.post("/api/translate")
    async def translate(request: Request, source: str, target: str) -> StreamingResponse:
        # Another website can't send this type without permission, which it never gets.
        if request.headers.get("content-type") != "audio/wav":
            raise HTTPException(415, "Send the recording as audio/wav.")
        speaker, listener = pick_language(source), pick_language(target)
        if speaker == listener:
            raise HTTPException(422, "Choose two different languages.")
        if not settings.api_key:
            raise HTTPException(503, "Add OPENROUTER_API_KEY to .env, then restart the app.")
        wav = await read_body(request)
        try:
            check_recording(wav)
        except AudioError as error:
            raise HTTPException(422, str(error)) from error
        if not limit.allow():
            raise HTTPException(429, "Too many turns in a minute. Wait a moment.")
        audio_type = "audio/mpeg" if settings.speech_format == "mp3" else "audio/wav"
        return StreamingResponse(
            run_turn(client, wav, speaker, listener, audio_type),
            media_type="text/event-stream",
        )

    if ui_folder.is_dir():
        app.mount("/", StaticFiles(directory=ui_folder, html=True))
    return app


def from_env() -> FastAPI:
    return create_app(Settings.from_env())
