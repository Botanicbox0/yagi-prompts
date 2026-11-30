#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${1:?usage: deploy-cloud-run.sh <gcp-project-id> <media-renderer-secret> [region]}"
SECRET="${2:?usage: deploy-cloud-run.sh <gcp-project-id> <media-renderer-secret> [region]}"
REGION="${3:-asia-northeast3}"
SERVICE="twings-media-renderer"
HERE="$(cd "$(dirname "$0")" && pwd)"

gcloud run deploy "$SERVICE" \
  --project "$PROJECT_ID" \
  --source "$HERE" \
  --region "$REGION" \
  --platform managed \
  --cpu 4 \
  --memory 4Gi \
  --min-instances 0 \
  --max-instances 10 \
  --concurrency 2 \
  --timeout 300 \
  --allow-unauthenticated \
  --set-env-vars "MEDIA_RENDERER_SECRET=$SECRET"
