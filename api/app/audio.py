"""Checks a recording before any money is spent on it.

The browser always sends 16 kHz mono 16-bit WAV, so nothing else is accepted.
"""

import io
import sys
import wave
from array import array

SAMPLE_RATE = 16_000
MAX_SECONDS = 30
MIN_SECONDS = 0.3
# Half a second of slack, because browsers stop a recording slightly late.
MAX_BYTES = int((MAX_SECONDS + 0.5) * SAMPLE_RATE * 2) + 1024
# Speech models invent words when given silence. Peak level, out of 32767.
SILENCE_PEAK = 300


class AudioError(ValueError):
    """The recording can't be used. The message is safe to show."""


def check_recording(data: bytes) -> None:
    try:
        with wave.open(io.BytesIO(data)) as recording:
            layout = (
                recording.getnchannels(),
                recording.getsampwidth(),
                recording.getframerate(),
            )
            frames = recording.readframes(recording.getnframes())
    except (wave.Error, EOFError, ValueError, RuntimeError) as error:
        raise AudioError("The recording is not a valid WAV file.") from error

    if layout != (1, 2, SAMPLE_RATE):
        raise AudioError("The recording must be 16 kHz mono 16-bit WAV.")

    seconds = len(frames) / 2 / SAMPLE_RATE
    if seconds < MIN_SECONDS:
        raise AudioError("That was too short. Tap, speak, then tap again.")
    if seconds > MAX_SECONDS + 0.5:
        raise AudioError(f"Keep each turn under {MAX_SECONDS} seconds.")

    samples = array("h", frames[: len(frames) // 2 * 2])
    if sys.byteorder == "big":
        samples.byteswap()
    if max(max(samples), -min(samples)) < SILENCE_PEAK:
        raise AudioError("No speech heard. Check your microphone and try again.")
