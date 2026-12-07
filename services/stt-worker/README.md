# TWINGS Faster-Whisper STT Worker (`services/stt-worker`)

Optional high-accuracy GPU worker for Editing Studio v2 (`POST /api/brand-studio/editor-transcribe`) that produces millisecond word-level timestamps (`words[]`) for kinetic captions and RMS-snapped speech keep intervals.

## Run on `YAGI-SERVER` (RTX PRO 6000) or Cloud Run GPU

```powershell
$env:STT_WORKER_SECRET = "<>=16-char random secret>"
$env:PORT = "8090"
python .\services\stt-worker\server.py
```

Configure on Vercel (`yagi-prompts`):
- `STT_WORKER_URL` = Worker base URL (e.g. `https://stt.internal.example.com`)
- `STT_WORKER_SECRET` = Matching Bearer secret (min 16 chars)

When `STT_WORKER_URL` is unset or unreachable, `/api/brand-studio/editor-transcribe` logs `studio_editor_transcribe_worker_fallback` and falls back automatically to Gemini STT.
