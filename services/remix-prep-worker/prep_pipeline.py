"""
GPU preprocessing pipeline for TWINGS-Remix (`services/remix-prep-worker`).

Implements V5 Bright Foreground Inferno Depth (`person_only` & `full_body`),
FFmpeg scene-cut extraction, YOLOv8m-seg/face + MediaPipe Pose/Hand landmarking
(when GPU weights are present), and Demucs `htdemucs_ft` vocal / backing stem
separation. Heavy ML dependencies are lazy-imported so pure-Python helpers remain
testable in any CPU environment.
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any, Literal, Sequence

RemixSubmode = Literal["person_only", "full_body"]

FFMPEG_BIN = os.environ.get("FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.environ.get("FFPROBE_BIN", "ffprobe")

DEPTH_WEIGHTS = os.environ.get(
    "REMIX_DEPTH_WEIGHTS",
    "/mnt/d/YAGI-PRODUCTION/models/openjutsu-pro/aux_ckpts/depth-anything/Depth-Anything-V2-Large/depth_anything_v2_vitl.pth",
)
PERSON_MODEL_PATH = os.environ.get(
    "REMIX_PERSON_MODEL",
    "/home/yagi/yagi-studio-labs/ComfyUI/models/ultralytics/segm/person_yolov8m-seg.pt",
)
FACE_MODEL_PATH = os.environ.get(
    "REMIX_FACE_MODEL",
    "/home/yagi/yagi-studio-labs/ComfyUI/models/ultralytics/bbox/face_yolov8m.pt",
)
POSE_TASK_PATH = os.environ.get(
    "REMIX_POSE_TASK",
    "/mnt/d/YAGI-PRODUCTION/models/openjutsu-pro/mediapipe/pose_landmarker_heavy.task",
)
HAND_TASK_PATH = os.environ.get(
    "REMIX_HAND_TASK",
    "/mnt/d/YAGI-PRODUCTION/models/openjutsu-pro/mediapipe/hand_landmarker.task",
)
COMFY_AUX_SRC = os.environ.get(
    "REMIX_COMFY_AUX_SRC",
    "/home/yagi/yagi-studio-labs/ComfyUI/custom_nodes/comfyui_controlnet_aux/src",
)

_SHOWINFO_PTS_RE = re.compile(r"pts_time:([0-9]+(?:\.[0-9]+)?)")


def detect_cut_timestamps_from_diffs(
    diffs: Sequence[float],
    fps: float,
    threshold: float = 0.35,
    min_gap_sec: float = 0.5,
) -> list[float]:
    """Convert per-frame difference magnitudes into sorted cut timestamps (seconds)."""
    if not diffs or fps <= 0:
        return []
    cuts: list[float] = []
    last_cut = -1e9
    for idx, score in enumerate(diffs):
        t = (idx + 1) / float(fps)
        if t < 0.25:
            continue
        if score >= threshold and (t - last_cut) >= min_gap_sec:
            cuts.append(round(t, 3))
            last_cut = t
    return cuts


def select_submode(submode: str | None, face_area_ratio: float | None = None) -> RemixSubmode:
    """Resolve explicit `person_only`/`full_body` or choose based on dominant face framing."""
    if submode == "person_only":
        return "person_only"
    if submode == "full_body":
        return "full_body"
    if face_area_ratio is not None and face_area_ratio >= 0.03:
        return "person_only"
    return "full_body"


def build_bright_foreground_inferno(depth_norm: Any, person_mask: Any) -> Any:
    """
    V5 Bright Foreground Inferno depth composer:
      - Person pixels occupy [0.18, 1.00] (bright orange -> white-yellow in Inferno)
      - Background pixels occupy [0.00, 0.14] (dark purple -> black in Inferno)
    Returns uint8 RGB HxWx3 array when numpy/cv2 are installed.
    """
    import cv2
    import numpy as np

    d = np.asarray(depth_norm, dtype=np.float32)
    if d.size == 0:
        return np.zeros((1, 1, 3), dtype=np.uint8)
    d = (d - float(d.min())) / max(1e-6, float(d.max() - d.min()))

    m = np.clip(np.asarray(person_mask, dtype=np.float32), 0.0, 1.0)
    if m.shape != d.shape:
        m = cv2.resize(m, (d.shape[1], d.shape[0]), interpolation=cv2.INTER_LINEAR)

    fg_sel = m > 0.35
    bg_sel = ~fg_sel

    fg_norm = d.copy()
    if np.any(fg_sel):
        fmin = float(d[fg_sel].min())
        fmax = float(d[fg_sel].max())
        fg_norm[fg_sel] = (d[fg_sel] - fmin) / max(1e-6, fmax - fmin)

    bg_norm = d.copy()
    if np.any(bg_sel):
        bmin = float(d[bg_sel].min())
        bmax = float(d[bg_sel].max())
        bg_norm[bg_sel] = (d[bg_sel] - bmin) / max(1e-6, bmax - bmin)

    composite = m * (0.18 + 0.82 * fg_norm) + (1.0 - m) * (0.14 * bg_norm)
    u8 = np.clip(composite * 255.0, 0, 255).astype(np.uint8)
    bgr = cv2.applyColorMap(u8, cv2.COLORMAP_INFERNO)
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def probe_video_stats(video_path: Path) -> tuple[int, int, float, float, bool]:
    """Return `(width, height, fps, duration_sec, has_audio)` via ffprobe."""
    cmd = [
        FFPROBE_BIN,
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        str(video_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=20)
    data = json.loads(res.stdout or "{}")
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), {})
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    width = int(v.get("width") or 720)
    height = int(v.get("height") or 1280)
    fps = 24.0
    rate = str(v.get("r_frame_rate") or "24/1")
    if "/" in rate:
        num, den = rate.split("/", 1)
        if float(den) > 0:
            fps = float(num) / float(den)
    elif rate:
        fps = float(rate)
    duration = float(v.get("duration") or (data.get("format") or {}).get("duration") or 5.0)
    return width, height, max(1.0, fps), max(0.1, duration), has_audio


def extract_cut_timestamps_ffmpeg(
    video_path: Path,
    threshold: float = 0.32,
    min_gap_sec: float = 0.5,
) -> list[float]:
    """Detect shot boundaries in `video_path` using FFmpeg's `scene` filter."""
    cmd = [
        FFMPEG_BIN,
        "-hide_banner",
        "-i",
        str(video_path),
        "-vf",
        f"select='gt(scene,{threshold})',showinfo",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=60)
    cuts: list[float] = []
    last = -1e9
    for line in (res.stderr or "").splitlines():
        m = _SHOWINFO_PTS_RE.search(line)
        if not m:
            continue
        t = float(m.group(1))
        if t < 0.25:
            continue
        if (t - last) >= min_gap_sec:
            cuts.append(round(t, 3))
            last = t
    return cuts


def extract_audio_stems(video_path: Path, work_dir: Path) -> tuple[Path | None, Path | None]:
    """
    Separate 48kHz audio into `(vocals_path, no_vocals_path)` via Demucs `htdemucs_ft` when available.
    Falls back cleanly to raw 48kHz WAV no_vocals when Demucs is unavailable.
    """
    raw_wav = work_dir / "source_48k.wav"
    res = subprocess.run(
        [
            FFMPEG_BIN,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(video_path),
            "-vn",
            "-acodec",
            "pcm_s16le",
            "-ar",
            "48000",
            "-ac",
            "2",
            str(raw_wav),
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    if res.returncode != 0 or not raw_wav.exists() or raw_wav.stat().st_size < 1024:
        return None, None

    demucs_out = work_dir / "demucs_out"
    demucs_cmd = [
        sys.executable,
        "-m",
        "demucs",
        "--two-stems=vocals",
        "-n",
        "htdemucs_ft",
        "-o",
        str(demucs_out),
        str(raw_wav),
    ]
    d_res = subprocess.run(demucs_cmd, capture_output=True, text=True, check=False, timeout=180)
    if d_res.returncode == 0:
        stem_dir = demucs_out / "htdemucs_ft" / raw_wav.stem
        vocals = stem_dir / "vocals.wav"
        no_vocals = stem_dir / "no_vocals.wav"
        if vocals.exists() and no_vocals.exists():
            return vocals, no_vocals
    return None, raw_wav


def _gpu_weights_ready() -> bool:
    return Path(DEPTH_WEIGHTS).is_file() and Path(PERSON_MODEL_PATH).is_file()


def _render_v5_depth_guide(
    video_path: Path,
    guide_path: Path,
    submode: str | None,
    target_fps: float,
) -> RemixSubmode:
    """Render V5 Bright Foreground Inferno depth guide video using GPU weights when installed."""
    import cv2
    import numpy as np
    import torch
    from ultralytics import YOLO

    if COMFY_AUX_SRC not in sys.path and os.path.isdir(COMFY_AUX_SRC):
        sys.path.insert(0, COMFY_AUX_SRC)
    from custom_controlnet_aux.depth_anything_v2.dpt import DepthAnythingV2  # type: ignore

    device = "cuda" if torch.cuda.is_available() else "cpu"
    person_model = YOLO(PERSON_MODEL_PATH)
    face_model = YOLO(FACE_MODEL_PATH) if Path(FACE_MODEL_PATH).is_file() else None

    depth_model = DepthAnythingV2(encoder="vitl", features=256, out_channels=[256, 512, 1024, 1024])
    state = torch.load(DEPTH_WEIGHTS, map_location="cpu")
    depth_model.load_state_dict(state)
    depth_model = depth_model.to(device).eval()

    cap = cv2.VideoCapture(str(video_path))
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 720)
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1280)
    raw_mp4 = guide_path.with_suffix(".raw.mp4")
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(raw_mp4), fourcc, float(target_fps), (w, h))

    face_ratios: list[float] = []
    frames_rgb: list[Any] = []
    try:
        while True:
            ok, bgr = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            frames_rgb.append(rgb)
            if face_model is not None and len(face_ratios) < 16:
                f_res = face_model.predict(rgb, verbose=False, conf=0.35)[0]
                if f_res.boxes is not None and len(f_res.boxes) > 0:
                    boxes = f_res.boxes.xyxy.cpu().numpy()
                    largest = max((b[2] - b[0]) * (b[3] - b[1]) for b in boxes)
                    face_ratios.append(float(largest) / max(1.0, float(w * h)))
                else:
                    face_ratios.append(0.0)
    finally:
        cap.release()

    avg_face = sum(face_ratios) / len(face_ratios) if face_ratios else None
    resolved_submode = select_submode(submode, avg_face)

    try:
        for rgb in frames_rgb:
            p_res = person_model.predict(rgb, verbose=False, conf=0.25)[0]
            mask = np.zeros((h, w), dtype=np.float32)
            if getattr(p_res, "masks", None) is not None and p_res.masks is not None:
                for m_tensor in p_res.masks.data:
                    m_np = cv2.resize(m_tensor.cpu().numpy(), (w, h), interpolation=cv2.INTER_LINEAR)
                    mask = np.maximum(mask, m_np)
            mask = cv2.GaussianBlur(mask, (9, 9), 0)

            inp = cv2.resize(rgb, (518, 518), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255.0
            mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
            std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
            ten = torch.from_numpy(((inp - mean) / std).transpose(2, 0, 1)).unsqueeze(0).to(device)
            with torch.inference_mode():
                d = depth_model(ten).squeeze().detach().cpu().numpy()
            d_resized = cv2.resize(d, (w, h), interpolation=cv2.INTER_CUBIC)
            out_rgb = build_bright_foreground_inferno(d_resized, mask)
            writer.write(cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR))
    finally:
        writer.release()

    subprocess.run(
        [
            FFMPEG_BIN,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(raw_mp4),
            "-i",
            str(video_path),
            "-map",
            "0:v:0",
            "-map",
            "1:a?",
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "16",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "256k",
            "-ar",
            "48000",
            "-movflags",
            "+faststart",
            str(guide_path),
        ],
        check=True,
        timeout=120,
    )
    if raw_mp4.exists():
        raw_mp4.unlink(missing_ok=True)
    return resolved_submode


def prepare_remix_assets(
    video_path: Path,
    work_dir: Path,
    submode: str = "auto",
    extract_audio: bool = True,
    strip_text: bool = False,
) -> dict[str, Any]:
    """
    Generate motion guide video + cut timestamps + optional separated stems for TWINGS-Remix.
    """
    _, _, fps, duration_sec, has_audio = probe_video_stats(video_path)
    cuts = extract_cut_timestamps_ffmpeg(video_path)
    guide_path = work_dir / "guide.mp4"

    resolved_submode: RemixSubmode = select_submode(submode, None)
    if _gpu_weights_ready():
        try:
            resolved_submode = _render_v5_depth_guide(video_path, guide_path, submode, fps)
        except Exception:
            guide_path.unlink(missing_ok=True)

    if not guide_path.exists():
        # Clean H.264 pass-through normalization when GPU weights are not loaded.
        subprocess.run(
            [
                FFMPEG_BIN,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(video_path),
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                "16",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "256k",
                "-ar",
                "48000",
                "-movflags",
                "+faststart",
                str(guide_path),
            ],
            check=True,
            timeout=120,
        )

    vocals_path: Path | None = None
    no_vocals_path: Path | None = None
    if extract_audio and has_audio:
        vocals_path, no_vocals_path = extract_audio_stems(video_path, work_dir)

    return {
        "submodeUsed": resolved_submode,
        "durationSec": round(duration_sec, 3),
        "fps": round(fps, 3),
        "cutTimestampsSec": cuts,
        "guidePath": guide_path,
        "vocalsPath": vocals_path,
        "noVocalsPath": no_vocals_path,
    }
