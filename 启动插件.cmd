@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\index.html" (
    echo 未找到插件页面。请先完整解压插件包，再运行本脚本。
    pause
    exit /b 1
)
set "NODE=node.exe"
"%NODE%" -e "process.exit(Number(!URL.parse))" >nul 2>&1
if errorlevel 1 set "NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%NODE%" -e "process.exit(Number(!URL.parse))" >nul 2>&1
if errorlevel 1 (
    echo 请安装 Node.js 22.1 或更新版本后重试。
    pause
    exit /b 1
)
"%NODE%" server.mjs
if errorlevel 1 pause
