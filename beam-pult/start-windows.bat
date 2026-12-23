@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Birinchi ishga tushirish: kerakli fayllar o'rnatilmoqda...
  call npm install
)
node server.js
pause
