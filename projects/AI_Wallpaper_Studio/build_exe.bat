@echo off
chcp 65001 >nul
setlocal enableextensions

echo ============================================
echo   AI Wallpaper Studio 一键打包单文件 EXE
echo ============================================

rem ------------------------------------------------------------------
rem 自动选择可用的 Python 解释器。
rem 注意：Windows 应用商店的 python.exe 只是占位符，不会真正执行，
rem       因此优先使用 py 启动器，其次才是 PATH 中的 python。
rem ------------------------------------------------------------------
set "PY="
py -3 --version >nul 2>&1
if not errorlevel 1 set "PY=py -3"
if not defined PY (
    python --version >nul 2>&1
    if not errorlevel 1 set "PY=python"
)
if not defined PY (
    echo [错误] 未找到可用的 Python，请先安装 Python 3.10+ 并勾选 Add python.exe to PATH。
    pause
    exit /b 1
)

echo [信息] 使用解释器: %PY%
%PY% --version

echo.
echo [1/2] 安装依赖...
%PY% -m pip install -r requirements.txt
if errorlevel 1 (
    echo [错误] 依赖安装失败，请确认已安装 Python 3.10+
    pause
    exit /b 1
)

echo.
echo [2/2] 开始打包...
%PY% -m PyInstaller --noconfirm --onefile --windowed ^
  --name "AI_Wallpaper_Studio" ^
  --icon "assets\app.ico" ^
  --add-data "frontend;frontend" ^
  --add-data "config;config" ^
  --add-data "extension;extension" ^
  --add-data "assets;assets" ^
  app.py
if errorlevel 1 (
    echo [错误] 打包失败，请查看上方 PyInstaller 日志排查。
    pause
    exit /b 1
)

echo.
echo [完成] 单文件 EXE 已生成在 dist\AI_Wallpaper_Studio.exe
echo 首次运行 EXE 时会自动在同级目录释放 config\ 与 extension\ 便于后续人工维护。
pause
