param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$Secret,
  [string]$Region = 'asia-northeast3',
  [string]$Service = 'twings-media-renderer'
)

$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Deploying $Service to Cloud Run ($Region) in project $ProjectId..."
gcloud run deploy $Service `
  --project $ProjectId `
  --source $Here `
  --region $Region `
  --platform managed `
  --cpu 4 `
  --memory 4Gi `
  --min-instances 0 `
  --max-instances 10 `
  --concurrency 2 `
  --timeout 300 `
  --allow-unauthenticated `
  --set-env-vars "MEDIA_RENDERER_SECRET=$Secret"
