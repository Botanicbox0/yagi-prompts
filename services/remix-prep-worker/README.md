# TWINGS-Remix Prep Worker (`services/remix-prep-worker`)

Local GPU preprocessing service on `YAGI-SERVER` (RTX PRO 6000 96GB) for TWINGS-Remix.
Extracts motion guides, shot cut timestamps (`cutTimestampsSec`), and optional separated vocal/backing stems (`vocalsBase64`, `noVocalsBase64`).

## Run on WSL / GPU Workstation

```bash
export REMIX_PREP_SECRET="<>=16-char random secret>"
export PORT=8092
python3 ./services/remix-prep-worker/server.py
```

Configure in Next.js server environment:
- `REMIX_PREP_URL` = Worker base URL (e.g. `https://prep.internal.example.com`)
- `REMIX_PREP_SECRET` = Matching Bearer secret (min 16 chars)

When unset or unreachable, `lib/brand-studio/prepare.ts` logs `studio_remix_prep_fallback` and falls back smoothly to direct reference video dispatch without interrupting generation.
