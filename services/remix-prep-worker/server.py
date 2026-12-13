#!/usr/bin/env python3
"""
Local GPU preprocessing HTTP worker for TWINGS-Remix (`services/remix-prep-worker`).

Endpoints:
  GET  /healthz
  POST /v1/prepare   (Authorization: Bearer <REMIX_PREP_SECRET>, JSON body { videoUrl, submode?, extractAudio?, stripText? })
"""

from __future__ import annotations

import base64
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import shutil
import socket
import tempfile
import urllib.parse
import urllib.request

from prep_pipeline import prepare_remix_assets

HOST = os.environ.get("REMIX_PREP_HOST", "127.0.0.1").strip() or "127.0.0.1"
PORT = int(os.environ.get("PORT", "8092"))
SECRET = os.environ.get("REMIX_PREP_SECRET", "").strip()
MAX_JSON_BYTES = 1_048_576
MAX_VIDEO_BYTES = 150 * 1024 * 1024


def is_authorized(auth_header: str) -> bool:
    if len(SECRET) < 16:
        return False
    parts = auth_header.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return False
    return hmac.compare_digest(parts[1].encode("utf-8"), SECRET.encode("utf-8"))


def _cuda_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def _validate_remote_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("invalid_video_url")
    if os.environ.get("REMIX_PREP_ALLOW_LOCAL") == "1":
        return
    try:
        infos = socket.getaddrinfo(parsed.hostname, None)
    except OSError:
        raise ValueError("unresolvable_video_host")
    for info in infos:
        raw_ip = info[4][0].split("%", 1)[0]
        try:
            addr = ipaddress.ip_address(raw_ip)
        except ValueError:
            continue
        if addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved or addr.is_multicast:
            raise ValueError("blocked_private_video_host")


def _download_video(url: str, dest: Path) -> None:
    if not (url.startswith("https://") or url.startswith("http://")):
        raise ValueError("invalid_video_url")
    _validate_remote_url(url)
    req = urllib.request.Request(url, method="GET")
    total = 0
    with urllib.request.urlopen(req, timeout=60) as resp:
        with dest.open("wb") as fh:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_VIDEO_BYTES:
                    raise ValueError("video_too_large")
                fh.write(chunk)
    if total == 0:
        raise ValueError("empty_video")


def _encode_optional(path: Path | None) -> str | None:
    if path is None or not path.exists():
        return None
    return base64.b64encode(path.read_bytes()).decode("ascii")


class Handler(BaseHTTPRequestHandler):
    def _json(self, status: int, data: dict) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        path = (self.path or "/").split("?", 1)[0]
        if path in ("/healthz", "/"):
            self._json(
                200,
                {
                    "ok": True,
                    "service": "twings-remix-prep-worker",
                    "cudaAvailable": _cuda_available(),
                },
            )
            return
        self._json(404, {"ok": False, "error": "not_found"})

    def do_POST(self) -> None:
        path = (self.path or "/").split("?", 1)[0]
        if path != "/v1/prepare":
            self._json(404, {"ok": False, "error": "not_found"})
            return
        if not is_authorized(self.headers.get("Authorization", "")):
            self._json(401, {"ok": False, "error": "unauthorized"})
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > MAX_JSON_BYTES:
            self._json(400, {"ok": False, "error": "invalid_payload_size"})
            return

        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._json(400, {"ok": False, "error": "invalid_json"})
            return

        video_url = str(body.get("videoUrl") or "").strip()
        submode = str(body.get("submode") or "auto")
        extract_audio = bool(body.get("extractAudio", True))
        strip_text = bool(body.get("stripText", False))

        work_dir = Path(tempfile.mkdtemp(prefix="twings-remix-prep-"))
        try:
            src_path = work_dir / "source.mp4"
            _download_video(video_url, src_path)
            result = prepare_remix_assets(
                src_path,
                work_dir,
                submode=submode,
                extract_audio=extract_audio,
                strip_text=strip_text,
            )
            guide_b64 = base64.b64encode(Path(result["guidePath"]).read_bytes()).decode("ascii")
            payload = {
                "ok": True,
                "submodeUsed": result["submodeUsed"],
                "durationSec": result["durationSec"],
                "fps": result["fps"],
                "cutTimestampsSec": result["cutTimestampsSec"],
                "guideBase64": guide_b64,
            }
            vocals_b64 = _encode_optional(result.get("vocalsPath"))
            no_vocals_b64 = _encode_optional(result.get("noVocalsPath"))
            if vocals_b64:
                payload["vocalsBase64"] = vocals_b64
            if no_vocals_b64:
                payload["noVocalsBase64"] = no_vocals_b64
            self._json(200, payload)
        except ValueError as err:
            self._json(400, {"ok": False, "error": str(err)})
        except Exception as err:
            self._json(500, {"ok": False, "error": str(err)[:200]})
        finally:
            shutil.rmtree(work_dir, ignore_errors=True)


def main() -> None:
    if len(SECRET) < 16:
        print("[remix-prep-worker] Warning: REMIX_PREP_SECRET is unset or shorter than 16 chars; /v1/prepare will reject calls.")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[remix-prep-worker] listening on {HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    main()
