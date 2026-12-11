@echo off
chcp 65001 > nul
title Kaigo Nikki 8 unit - server (jangan ditutup)
cd /d "%~dp0"

where node > nul 2>&1
if errorlevel 1 (
  echo.
  echo  [!] Node.js belum terinstal di komputer ini.
  echo      Instal dulu dari https://nodejs.org/  ^(pilih versi LTS^),
  echo      lalu klik dua kali start.bat lagi.
  echo.
  pause
  exit /b 1
)

rem Database SQLite butuh Node.js 22.13 ke atas (node:sqlite sudah ada di dalam Node.js)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo.
  echo  [!] Versi Node.js di komputer ini terlalu lama:
  node -v
  echo      Kaigo Nikki sekarang memakai database SQLite yang butuh Node.js 22.13 ke atas.
  echo      Instal versi LTS terbaru dari https://nodejs.org/ lalu klik dua kali start.bat lagi.
  echo      Data lama tidak hilang.
  echo.
  pause
  exit /b 1
)

rem Buka browser 2 detik setelah server mulai (kecuali saat jalan otomatis waktu Windows menyala)
if /i not "%~1"=="--no-browser" start "" /min cmd /c "timeout /t 2 > nul & start http://localhost:3000"

node server.js

echo.
echo  Server berhenti. Kalau ada pesan error di atas, foto layar ini dan kirimkan.
pause
