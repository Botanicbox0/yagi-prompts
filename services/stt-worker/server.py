#!/usr/bin/env python3
"""
Faster-Whisper GPU STT + RMS-valley silence boundary worker for Brand TWINGS (`services/stt-worker`).

Endpoints:
  GET  /healthz
  POST /v1/transcribe   (Authorization: Bearer <STT_WORKER_SECRET>, multipart: audio, locale, durationSec)

Returns:
  {"segments": [{"startSec", "endSec", "text", "words": [{"text", "startSec", "endSec"}]}], "keepIntervals": [...]}
"""

import array
from email.parser import BytesParser
from email.policy import default as email_policy
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import tempfile
import threading
import wave

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import ctranslate2

for _dll_dir in [
    os.path.dirname(ctranslate2.__file__),
    r"C:\Program Files\Blackmagic Design\DaVinci Resolve",
]:
    if os.path.isdir(_dll_dir):
        if hasattr(os, "add_dll_directory"):
            os.add_dll_directory(_dll_dir)
        os.environ["PATH"] = _dll_dir + os.pathsep + os.environ.get("PATH", "")

from faster_whisper import WhisperModel

PORT = int(os.environ.get("PORT", "8090"))
SECRET = os.environ.get("STT_WORKER_SECRET", "").strip()
MODEL_ID = os.environ.get("STT_MODEL_ID", "large-v3-turbo").strip() or "large-v3-turbo"
MAX_BODY_BYTES = 11_000_000  # 10MB WAV + multipart overhead

_model_lock = threading.Lock()
_model_instance = None
_model_device = "unknown"


def get_model():
    global _model_instance, _model_device
    if _model_instance is not None:
        return _model_instance, _model_device
    with _model_lock:
        if _model_instance is not None:
            return _model_instance, _model_device
        local_only = os.environ.get("STT_LOCAL_ONLY", "0") == "1"
        try:
            _model_instance = WhisperModel(
                MODEL_ID,
                device="cuda",
                compute_type="float16",
                local_files_only=local_only,
            )
            _model_device = "cuda:float16"
        except Exception:
            _model_instance = WhisperModel(
                MODEL_ID,
                device="cpu",
                compute_type="int8",
                local_files_only=local_only,
            )
            _model_device = "cpu:int8"
        return _model_instance, _model_device


def is_authorized(auth_header: str) -> bool:
    if len(SECRET) < 16:
        return False
    parts = auth_header.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return False
    return hmac.compare_digest(parts[1].encode("utf-8"), SECRET.encode("utf-8"))


def compute_rms_db_10ms(wav_path: Path):
    try:
        with wave.open(str(wav_path), "rb") as wf:
            rate = wf.getframerate()
            frames = wf.getnframes()
            raw = wf.readframes(frames)
        samples = array.array("h")
        samples.frombytes(raw)
        win = max(1, int(rate * 0.010))
        dbs = []
        for i in range(0, len(samples) - win + 1, win):
            chunk = samples[i : i + win]
            rms = math.sqrt(sum(x * x for x in chunk) / float(win))
            dbs.append(20.0 * math.log10((rms + 1e-9) / 32768.0))
        return dbs, frames / float(rate)
    except Exception:
        return [], 0.0


def snap_keep_intervals(words, dbs, duration_sec):
    if not words or duration_sec <= 0:
        return []
    if dbs:
        s = sorted(dbs)
        p15 = s[max(0, int(0.15 * len(s)))]
        p95 = s[min(len(s) - 1, int(0.95 * len(s)))]
        thresh = max(-48.0, min(-22.0, max(min(p15 + 11.0, p95 - 12.0), p95 - 26.0)))
    else:
        thresh = -35.0

    chunks = [[words[0]["startSec"], words[0]["endSec"]]]
    for w in words[1:]:
        if w["startSec"] - chunks[-1][1] <= 0.35:
            chunks[-1][1] = max(chunks[-1][1], w["endSec"])
        else:
            chunks.append([w["startSec"], w["endSec"]])

    snapped = []
    for st, en in chunks:
        if dbs:
            lo = max(0, min(len(dbs) - 1, int(math.floor(max(0.0, st - 0.35) / 0.010))))
            hi = max(lo, min(len(dbs) - 1, int(math.ceil(max(0.0, st - 0.04) / 0.010))))
            s_idx = min(range(lo, hi + 1), key=lambda k: dbs[k])
            e_lo = max(0, min(len(dbs) - 1, int(math.floor(min(duration_sec, en + 0.12) / 0.010))))
            e_hi = max(e_lo, min(len(dbs) - 1, int(math.ceil(min(duration_sec, en + 0.95) / 0.010))))
            q_idx = next((k for k in range(e_lo, e_hi + 1) if dbs[k] <= thresh - 2.0), None)
            if q_idx is None:
                q_idx = min(range(e_lo, e_hi + 1), key=lambda k: dbs[k])
            snapped.append([round(s_idx * 0.010, 2), round(q_idx * 0.010, 2)])
        else:
            snapped.append([round(max(0.0, st - 0.15), 2), round(min(duration_sec, en + 0.25), 2)])

    merged = [snapped[0]]
    for a, b in snapped[1:]:
        if a <= merged[-1][1] or (a - merged[-1][1]) <= 0.45:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    return [{"startSec": a, "endSec": b} for a, b in merged if b - a >= 0.15]


def group_words_into_captions(words, max_chars: int, duration_sec: float):
    captions = []
    cur = []
    for w in words:
        cand_text = " ".join([*(x["text"] for x in cur), w["text"]]).strip()
        gap = (w["startSec"] - cur[-1]["endSec"]) if cur else 0.0
        if cur and (len(cand_text) > max_chars or gap > 0.65):
            st = max(0.0, round(cur[0]["startSec"], 2))
            en = min(duration_sec, max(st + 0.2, round(cur[-1]["endSec"], 2)))
            captions.append({
                "startSec": st,
                "endSec": en,
                "text": " ".join(x["text"] for x in cur).strip()[:80],
                "words": cur[:32],
            })
            cur = [w]
        else:
            cur.append(w)
    if cur:
        st = max(0.0, round(cur[0]["startSec"], 2))
        en = min(duration_sec, max(st + 0.2, round(cur[-1]["endSec"], 2)))
        captions.append({
            "startSec": st,
            "endSec": en,
            "text": " ".join(x["text"] for x in cur).strip()[:80],
            "words": cur[:32],
        })
    return captions[:120]


def parse_multipart(content_type: str, body: bytes):
    raw_msg = (
        b"Content-Type: " + content_type.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body
    )
    msg = BytesParser(policy=email_policy).parsebytes(raw_msg)
    fields = {}
    audio_bytes = None
    if msg.is_multipart():
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            payload = part.get_payload(decode=True)
            if name == "audio":
                audio_bytes = payload
            elif name and payload is not None:
                fields[name] = payload.decode("utf-8", errors="ignore").strip()
    return fields, audio_bytes


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def send_json(self, status: int, data: dict):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.split("?")[0] in ("/healthz", "/"):
            self.send_json(200, {"ok": True, "service": "twings-stt-worker", "device": _model_device})
        else:
            self.send_json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        if self.path.split("?")[0] != "/v1/transcribe":
            return self.send_json(404, {"ok": False, "error": "not_found"})
        if not is_authorized(self.headers.get("Authorization", "")):
            return self.send_json(401, {"ok": False, "error": "unauthorized"})

        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > MAX_BODY_BYTES:
            return self.send_json(400, {"ok": False, "error": "invalid_length"})
        ctype = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in ctype.lower():
            return self.send_json(400, {"ok": False, "error": "expected_multipart"})

        body = self.rfile.read(length)
        fields, audio_bytes = parse_multipart(ctype, body)
        if not audio_bytes or len(audio_bytes) <= 44 or len(audio_bytes) > 10_000_000:
            return self.send_json(400, {"ok": False, "error": "invalid_audio"})

        locale = "en" if fields.get("locale", "").lower() == "en" else "ko"
        try:
            duration_sec = max(0.5, min(600.0, float(fields.get("durationSec", "60"))))
        except ValueError:
            duration_sec = 60.0

        with tempfile.TemporaryDirectory(prefix="twings-stt-") as td:
            wav_path = Path(td) / "input.wav"
            wav_path.write_bytes(audio_bytes)
            model, _ = get_model()
            segs_iter, info = model.transcribe(
                str(wav_path),
                language=None,
                word_timestamps=True,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 450, "speech_pad_ms": 100},
                beam_size=5,
            )
            words = []
            for seg in segs_iter:
                for w in seg.words or []:
                    wt = w.word.strip()
                    if wt:
                        words.append({
                            "text": wt[:40],
                            "startSec": max(0.0, round(float(w.start), 2)),
                            "endSec": max(0.02, round(float(w.end), 2)),
                        })
            dbs, wav_dur = compute_rms_db_10ms(wav_path)
            eff_dur = wav_dur if wav_dur > 0 else duration_sec
            max_chars = 26 if (info.language == "ko" or locale == "ko") else 42
            segments = group_words_into_captions(words, max_chars=max_chars, duration_sec=eff_dur)
            keep_intervals = snap_keep_intervals(words, dbs, eff_dur)
            return self.send_json(200, {"segments": segments, "keepIntervals": keep_intervals})


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
