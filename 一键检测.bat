@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================
echo   中转站可用性一键检测 (Claude / Codex)
echo ============================================
echo.

REM 首次运行自动安装依赖
if not exist "node_modules\sql.js" (
  echo [提示] 正在安装依赖 sql.js ...
  call npm install
  echo.
)

REM 运行检测，%* 会把额外参数透传给 CLI，例如: 一键检测.bat --claude-only
node src\index.js %*

echo.
echo ============================================
pause
endlocal
