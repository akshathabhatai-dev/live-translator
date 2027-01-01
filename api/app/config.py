"""Settings from environment variables, and the languages the app offers."""

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Language:
    code: str  # ISO 639-1
    name: str
    native: str


LANGUAGES = {
    language.code: language
    for language in (
        Language("en", "English", "English"),
        Language("hi", "Hindi", "हिन्दी"),
        Language("kn", "Kannada", "ಕನ್ನಡ"),
        Language("ta", "Tamil", "தமிழ்"),
        Language("te", "Telugu", "తెలుగు"),
        Language("es", "Spanish", "Español"),
        Language("fr", "French", "Français"),
        Language("ja", "Japanese", "日本語"),
    )
}


def _env(name: str, default: str) -> str:
    return os.environ.get(name, "").strip() or default


@dataclass(frozen=True)
class Settings:
    api_key: str = field(repr=False)
    base_url: str
    transcribe_model: str
    translate_model: str
    translate_effort: str
    speech_model: str
    speech_voice: str
    speech_format: str
    turns_per_minute: int
    allowed_hosts: tuple[str, ...]

    @classmethod
    def from_env(cls) -> "Settings":
        speech_format = _env("SPEECH_FORMAT", "wav")
        if speech_format not in ("wav", "mp3"):
            raise ValueError("SPEECH_FORMAT must be wav or mp3")
        return cls(
            api_key=_env("OPENROUTER_API_KEY", ""),
            base_url=_env("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
            transcribe_model=_env("TRANSCRIBE_MODEL", "microsoft/mai-transcribe-2.5"),
            translate_model=_env("TRANSLATE_MODEL", "anthropic/claude-sonnet-5.6"),
            translate_effort=_env("TRANSLATE_EFFORT", "minimal"),
            speech_model=_env("SPEECH_MODEL", "google/gemini-3.8-flash-lite-tts"),
            speech_voice=_env("SPEECH_VOICE", "Kore"),
            speech_format=speech_format,
            turns_per_minute=int(_env("TURNS_PER_MINUTE", "20")),
            allowed_hosts=tuple(_env("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")),
        )
