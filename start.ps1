$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$bundledNode = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

if (Test-Path $bundledNode) {
  & $bundledNode (Join-Path $projectRoot "server.js")
  exit $LASTEXITCODE
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) {
  & $nodeCommand.Source (Join-Path $projectRoot "server.js")
  exit $LASTEXITCODE
}

Write-Host "没有找到可用的 Node.js。请先安装 Node.js 18 或更高版本：" -ForegroundColor Yellow
Write-Host "https://nodejs.org/"
exit 1
