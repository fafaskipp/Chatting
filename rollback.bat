@echo off
title Kaigo Nikki - kembali ke versi sebelumnya
rem Mengembalikan versi yang disimpan oleh update.bat. Penjelasan: SETUP-WINDOWS.md
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\rollback.ps1" & exit /b
