@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================
echo   Relay Check - Claude / Codex availability
echo ============================================
echo.

REM 首次运行自动安装依赖
if not exist "node_modules\sql.js" (
  echo [info] installing dependency sql.js ...
  call npm install
  echo.
)

REM 运行检测，%* 会把额外参数透传给 CLI，例如: check.bat --claude-only
node src\index.js %*

echo.
echo ============================================
pause
endlocal
