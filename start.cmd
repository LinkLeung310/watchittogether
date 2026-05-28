@echo off
setlocal

set "PROJECT_ROOT=%~dp0"
set "BUNDLED_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

if exist "%BUNDLED_NODE%" (
  "%BUNDLED_NODE%" "%PROJECT_ROOT%server.js"
  exit /b %ERRORLEVEL%
)

where node >nul 2>nul
if %ERRORLEVEL% equ 0 (
  node "%PROJECT_ROOT%server.js"
  exit /b %ERRORLEVEL%
)

echo 没有找到可用的 Node.js。请先安装 Node.js 18 或更高版本：
echo https://nodejs.org/
exit /b 1
