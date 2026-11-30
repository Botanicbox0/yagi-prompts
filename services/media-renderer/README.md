# TWINGS Media Renderer (`services/media-renderer`)

24/7 Scale-to-Zero Docker service for:
1. **Template Post-Processing** (`POST /v1/post-process`): transparent Logo PNG overlay, Korean/English subtitle burn-in (`x ∈ [130, 950]`, `y ∈ [250, 1440]` 9:16 safe zones), pure OLED `#000000` letterbox, `-9 LUFS` / `-14 LUFS` audio normalization.
2. **Brand Studio Server Motion Rendering** (`POST /v1/motion-render`): multi-clip stitch, timeline overlays, subtitles, BGM mixing, and optional HyperFrames HTML motion overlays rasterized via Headless Chromium.

## Deploy to Google Cloud Run (Seoul `asia-northeast3`)

```powershell
# 1. Generate a strong secret (never commit it)
$secret = -join ((1..48) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })

# 2. Authenticate once and deploy (uses Cloud Build -> Scale-to-Zero, min-instances=0)
gcloud auth login
.\services\media-renderer\deploy-cloud-run.ps1 -ProjectId "<YOUR_GCP_PROJECT_ID>" -Secret $secret
```

Then set on Vercel Production (`yagi-prompts`):
- `MEDIA_RENDERER_URL` = Cloud Run service URL (e.g. `https://twings-media-renderer-xxxx-du.a.run.app`)
- `MEDIA_RENDERER_SECRET` = `$secret`

When `MEDIA_RENDERER_URL` is unset, standard templates continue rendering cleanly and templates with `postProcessSpec.enabled = true` log a skip notice and deliver the raw video rather than failing customer orders.
