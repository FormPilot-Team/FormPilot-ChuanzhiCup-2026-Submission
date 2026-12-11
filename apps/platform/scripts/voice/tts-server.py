# FormPilot local coach voice service (loopback only).
#
# The training pages send each coaching line here (BrowserSpeechAdapter, GET /v1/tts?text=...) and play the MP3.
# If this service is not running, the pages fall back to the browser's own speech synthesis.
#
#   python scripts/voice/tts-server.py            (port 4323, engine "edge")
#   env: FP_TTS_PORT, FP_TTS_VOICE (default zh-CN-XiaoxiaoNeural), FP_TTS_RATE (default +0%),
#        FP_TTS_CACHE (default apps/platform/.voice-cache), FP_TTS_ORIGINS (comma list, default 127.0.0.1/localhost:4176)
#
# Engine "edge" sends only the coaching line text (no user data) to the Microsoft Edge online voice service via the
# edge-tts package. Generated audio is cached on disk, so a line is synthesised once. A fully offline engine
# (CosyVoice 2, Apache-2.0) can replace it behind the same endpoint.
import asyncio
import hashlib
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

try:
    import edge_tts
except ImportError:  # pragma: no cover
    print("edge-tts is required: python -m pip install edge-tts", file=sys.stderr)
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[2]
PORT = int(os.environ.get("FP_TTS_PORT", "4323"))
VOICE = os.environ.get("FP_TTS_VOICE", "zh-CN-XiaoxiaoNeural")
RATE = os.environ.get("FP_TTS_RATE", "+0%")
CACHE = Path(os.environ.get("FP_TTS_CACHE", str(ROOT / ".voice-cache")))
ORIGINS = set(filter(None, os.environ.get("FP_TTS_ORIGINS", "http://127.0.0.1:4176,http://localhost:4176").split(",")))
MAX_CHARS = 300
CACHE.mkdir(parents=True, exist_ok=True)
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def cache_path(text: str) -> Path:
    key = hashlib.sha256(f"{VOICE}|{RATE}|{text}".encode("utf-8")).hexdigest()[:32]
    return CACHE / f"{key}.mp3"


def cached(text: str) -> bool:
    path = cache_path(text)
    return path.exists() and path.stat().st_size > 0


def _quiet(fn, *args):
    try:
        fn(*args)
    except Exception:
        pass


def synthesise(text: str) -> Path:
    path = cache_path(text)
    key = path.stem
    if path.exists() and path.stat().st_size > 0:
        return path
    with _locks_guard:
        lock = _locks.setdefault(key, threading.Lock())
    with lock:
        if not (path.exists() and path.stat().st_size > 0):
            tmp = path.with_suffix(".part")
            asyncio.run(edge_tts.Communicate(text, VOICE, rate=RATE).save(str(tmp)))
            tmp.replace(path)
    return path


class Handler(BaseHTTPRequestHandler):
    server_version = "FormPilotVoice/1"

    def log_message(self, fmt, *args):  # route and status only, never the text
        sys.stderr.write("%s %s\n" % (self.command, urlparse(self.path).path))

    def _cors(self):
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _json(self, status: int, body: dict):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/health":
            return self._json(200, {"ok": True, "engine": "edge", "voice": VOICE})
        if url.path != "/v1/tts":
            return self._json(404, {"error": "NOT_FOUND"})
        query = parse_qs(url.query)
        text = (query.get("text") or [""])[0].strip()
        if not text or len(text) > MAX_CHARS:
            return self._json(400, {"error": "BAD_TEXT"})
        if (query.get("wait") or ["1"])[0] == "0" and not cached(text):
            # Not cached yet: generate in the background and let the page use its own voice this time.
            threading.Thread(target=lambda: _quiet(synthesise, text), daemon=True).start()
            return self._json(202, {"queued": True})
        try:
            path = synthesise(text)
        except Exception:
            return self._json(502, {"error": "TTS_FAILED"})
        data = path.read_bytes()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"FormPilot voice service on http://127.0.0.1:{PORT} · engine edge · voice {VOICE} · cache {CACHE}", flush=True)
    server.serve_forever()
