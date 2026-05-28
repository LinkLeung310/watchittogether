$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$toolsDir = Join-Path $projectRoot "tools"
$cloudflared = Join-Path $toolsDir "cloudflared.exe"
$cloudflaredUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
$runId = Get-Date -Format "yyyyMMdd-HHmmss"
$serverLog = Join-Path $projectRoot "server.public.$runId.log"
$serverErrLog = Join-Path $projectRoot "server.public.$runId.err.log"
$tunnelOutLog = Join-Path $projectRoot "tunnel.$runId.out.log"
$tunnelErrLog = Join-Path $projectRoot "tunnel.$runId.err.log"
$publicUrlFile = Join-Path $projectRoot "public-url.txt"

function Find-Node {
  $bundledNode = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
  if (Test-Path $bundledNode) {
    return $bundledNode
  }

  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCommand) {
    return $nodeCommand.Source
  }

  throw "Node.js was not found. Please install Node.js 18 or newer."
}

function Find-Free-Port {
  for ($candidate = 3000; $candidate -lt 3100; $candidate++) {
    $listener = $null
    try {
      $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $candidate)
      $listener.Start()
      return $candidate
    } catch {
      # Try the next port.
    } finally {
      if ($listener) {
        $listener.Stop()
      }
    }
  }

  throw "No free local port was found between 3000 and 3099."
}

function Wait-For-Local-Site {
  for ($i = 0; $i -lt 25; $i++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing $localUrl -TimeoutSec 2
      if ($response.StatusCode -eq 200) {
        return
      }
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }
  throw "The local site did not start. Please check $serverLog and $serverErrLog."
}

function Wait-For-Tunnel-Url {
  for ($i = 0; $i -lt 80; $i++) {
    $content = ""
    if (Test-Path $tunnelOutLog) {
      $content += Get-Content $tunnelOutLog -Raw -ErrorAction SilentlyContinue
    }
    if (Test-Path $tunnelErrLog) {
      $content += Get-Content $tunnelErrLog -Raw -ErrorAction SilentlyContinue
    }

    $match = [regex]::Match($content, "https://[-a-z0-9]+\.trycloudflare\.com")
    if ($match.Success) {
      return $match.Value
    }

    Start-Sleep -Seconds 1
  }

  throw "Public tunnel URL timed out. Please check $tunnelErrLog."
}

New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null

if (-not (Test-Path $cloudflared)) {
  Write-Host "Downloading free Cloudflare Tunnel tool..." -ForegroundColor Cyan
  Invoke-WebRequest -UseBasicParsing -Uri $cloudflaredUrl -OutFile $cloudflared
}

Remove-Item $publicUrlFile -ErrorAction SilentlyContinue

$node = Find-Node
$port = Find-Free-Port
$localUrl = "http://127.0.0.1:$port"
Write-Host "Starting local website..." -ForegroundColor Cyan
Write-Host "Local website URL: $localUrl" -ForegroundColor DarkGray
$server = Start-Process -FilePath $node -ArgumentList @("server.js", "--port=$port") -WorkingDirectory $projectRoot -RedirectStandardOutput $serverLog -RedirectStandardError $serverErrLog -PassThru -WindowStyle Hidden

try {
  Wait-For-Local-Site

  Write-Host "Creating free public URL..." -ForegroundColor Cyan
  $tunnel = Start-Process -FilePath $cloudflared -ArgumentList @("tunnel", "--url", $localUrl, "--no-autoupdate") -WorkingDirectory $projectRoot -RedirectStandardOutput $tunnelOutLog -RedirectStandardError $tunnelErrLog -PassThru -WindowStyle Hidden
  $publicUrl = Wait-For-Tunnel-Url
  Set-Content -Path $publicUrlFile -Value $publicUrl -Encoding ASCII

  try {
    Set-Clipboard $publicUrl
  } catch {
    # Clipboard may be unavailable in some shells.
  }

  Write-Host ""
  Write-Host "Public URL is ready:" -ForegroundColor Green
  Write-Host $publicUrl -ForegroundColor Yellow
  Write-Host ""
  Write-Host "The URL was copied to clipboard if clipboard access is available." -ForegroundColor Green
  Write-Host "Send it to your partner. Keep this window open; closing it stops the URL."
  Write-Host ""
  Read-Host "Press Enter to stop the website and public URL"
} finally {
  if ($tunnel -and -not $tunnel.HasExited) {
    Stop-Process -Id $tunnel.Id -Force
  }
  if ($server -and -not $server.HasExited) {
    Stop-Process -Id $server.Id -Force
  }
}
