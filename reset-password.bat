@echo off
chcp 65001 > nul
title Kaigo Nikki - password reset
cd /d "%~dp0"
rem Lupa password (terutama care manager): klik dua kali file ini di komputer server.
rem Server boleh tetap menyala. Akun dipilih, lalu password diganti dengan password sementara 6 angka.
where node > nul 2>&1
if errorlevel 1 (
  echo  [!] Node.js belum terinstal di komputer ini.
  pause
  exit /b 1
)
node tools\reset-password.js --ask
echo.
pause
