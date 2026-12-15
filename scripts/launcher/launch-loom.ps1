param(
  [int]$Port = 3300,
  [string]$Path = '/loom'
)

$ErrorActionPreference = 'SilentlyContinue'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$TargetUrl = "http://127.0.0.1:$Port$Path"
$HealthUrl = "http://127.0.0.1:$Port/loom"
$StateDir = Join-Path $RepoRoot '.loom-desktop'
$BootHtml = Join-Path $StateDir 'loom-boot.html'
$OfflineHtml = Join-Path $RepoRoot 'docs\design\loom-share\twings-loom.html'
$LogFile = Join-Path $StateDir 'server.log'
$PidFile = Join-Path $StateDir 'server.pid'

function Find-AppBrowser {
  $candidates = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return $null
}

function Test-LoomServer {
  try {
    $req = [System.Net.HttpWebRequest]::Create($HealthUrl)
    $req.Timeout = 700
    $req.Method = 'GET'
    $resp = $req.GetResponse()
    $code = [int]$resp.StatusCode
    $resp.Close()
    return ($code -eq 200)
  } catch {
    return $false
  }
}

function Open-FramelessWindow([string]$Url) {
  $browser = Find-AppBrowser
  if ($browser) {
    Start-Process -FilePath $browser -ArgumentList @("--app=$Url", '--window-size=1640,1040')
  } else {
    Start-Process $Url
  }
}

if (Test-LoomServer) {
  Open-FramelessWindow $TargetUrl
  exit 0
}

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

$offlineUri = ''
if (Test-Path $OfflineHtml) {
  $offlineUri = ([System.Uri]$OfflineHtml).AbsoluteUri
}

$bootContent = @"
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>TWINGS LOOM — 스튜디오 시작 중</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #08080A; color: #EFEFF1; font-family: Pretendard, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .card { width: min(460px, 90vw); border: 1px solid rgba(255,255,255,0.1); border-radius: 22px; background: #101013; padding: 32px; text-align: center; }
  .mark { display: grid; grid-template-columns: repeat(2, 18px); gap: 6px; justify-content: center; margin-bottom: 18px; }
  .mark span { width: 18px; height: 18px; border-radius: 5px; background: #27272A; display: block; }
  .mark span:nth-child(1) { background: #F4F4F5; }
  .mark span:nth-child(4) { background: #FF58AE; animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.92); } }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  p { margin: 0; font-size: 13px; color: #A1A1AA; line-height: 1.6; }
  .actions { margin-top: 22px; display: flex; justify-content: center; gap: 10px; }
  a { display: inline-flex; align-items: center; min-height: 38px; padding: 0 18px; border-radius: 999px; font-size: 12px; font-weight: 600; text-decoration: none; border: 1px solid rgba(255,255,255,0.16); color: #EFEFF1; }
  a:hover { border-color: #FF58AE; color: #FF58AE; }
</style>
</head>
<body>
  <div class="card">
    <div class="mark"><span></span><span></span><span></span><span></span></div>
    <h1>TWINGS LOOM 스튜디오 여는 중</h1>
    <p id="msg">로컬 4시안 스튜디오(포트 $Port)를 백그라운드에서 깨우고 있습니다.<br/>준비되면 자동으로 전환됩니다.</p>
    <div class="actions">
      $(if ($offlineUri) { "<a href=`"$offlineUri`">기다리지 않고 오프라인 HTML 바로 보기</a>" } else { "" })
    </div>
  </div>
  <script>
    const TARGET = '$TargetUrl';
    async function poll() {
      try {
        await fetch(TARGET, { mode: 'no-cors', cache: 'no-store' });
        window.location.replace(TARGET);
        return;
      } catch {}
      setTimeout(poll, 450);
    }
    setTimeout(poll, 500);
  </script>
</body>
</html>
"@
Set-Content -Path $BootHtml -Value $bootContent -Encoding UTF8

$bootUri = ([System.Uri]$BootHtml).AbsoluteUri
Open-FramelessWindow $bootUri

$cmdLine = "set PLAYBOOK_MODE=local&& set TWINGS_LOOM=on&& set TWINGS_MAKER_BLOG=on&& set TWINGS_FORMAT_CREATORS=on&& set TWINGS_CREATOR_APPLICATIONS=on&& set FREESTYLE_STUDIO=on&& set BRAND_STUDIO_V2=on&& set BRAND_ROOMS=on&& set NEXT_PUBLIC_APP_URL=http://127.0.0.1:$Port&& npx next dev -p $Port > `"$LogFile`" 2>&1"
$proc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmdLine -WorkingDirectory $RepoRoot -WindowStyle Hidden -PassThru
if ($proc) {
  Set-Content -Path $PidFile -Value "$($proc.Id)" -Encoding ASCII
}
