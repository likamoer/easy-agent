@echo off
chcp 65001 >nul
title 片场 · 自媒体工作台
cd /d "%~dp0.."
node studio\start.mjs
if errorlevel 1 (
  echo.
  echo 启动失败。请确认已安装 Node.js 18 或更高版本。
  pause
)
