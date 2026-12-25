@echo off
title Kaigo Nikki - update
rem Klik dua kali, atau tarik file ZIP versi baru ke atas file ini. Penjelasan: SETUP-WINDOWS.md
rem Semua perintah ada di satu baris supaya aman walaupun file ini ikut diganti saat update.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\update.ps1" -Source "%~1" & exit /b
