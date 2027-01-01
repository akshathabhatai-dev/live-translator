"""Answers like OpenRouter for browser tests. Checks that real audio arrived."""

import base64
import io
import json
import math
import struct
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HEARD = {"en": "Where is the train station?", "hi": "बस मोड़ पर ही है।"}
TRANSLATED = {HEARD["en"]: "रेलवे स्टेशन कहाँ है?", HEARD["hi"]: "It is just around the corner."}


def tone() -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setparams((1, 2, 24000, 0, "NONE", ""))
        file.writeframes(
            b"".join(struct.pack("<h", int(6000 * math.sin(i / 9))) for i in range(12000))
        )
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path.startswith("/generation"):
            self.reply_json({"data": {"total_cost": 0.0021}})
        else:
            self.reply(b"ok", "text/plain")

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        time.sleep(0.2)  # So each step shows as running for a moment.
        if self.path == "/audio/transcriptions":
            with wave.open(io.BytesIO(base64.b64decode(body["input_audio"]["data"]))) as file:
                seconds = file.getnframes() / file.getframerate()
                good = file.getframerate() == 16000 and 0.8 < seconds < 8
            text = HEARD[body["language"]] if good else f"unexpected audio: {seconds:.2f} s"
            self.reply_json({"text": text, "usage": {"cost": 0.0002}})
        elif self.path == "/chat/completions":
            text = body["messages"][-1]["content"]
            usage = {"cost": 0.0013, "prompt_tokens": 171, "completion_tokens": 96}
            choices = [{"message": {"content": TRANSLATED.get(text, text)}}]
            self.reply_json({"choices": choices, "usage": usage})
        else:
            self.reply(tone(), "audio/wav")

    def reply_json(self, data: object) -> None:
        self.reply(json.dumps(data).encode(), "application/json")

    def reply(self, data: bytes, kind: str) -> None:
        self.send_response(200)
        self.send_header("content-type", kind)
        self.send_header("x-generation-id", "gen-test")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args: object) -> None:
        pass


ThreadingHTTPServer(("", 9000), Handler).serve_forever()
