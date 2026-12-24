@echo off
chcp 65001 > nul
cd /d "%~dp0"
rem Data lama (versi JSON, db.json) ditambahkan ke satu unit di versi sekarang (SQLite).
rem Data sekarang tidak dihapus. Tutup dulu jendela server sebelum menjalankan ini.
echo.
echo  === Tambahkan data lama (db.json) ke unit ===
echo  Tutup dulu jendela server (start.bat) sebelum lanjut.
echo.
set "FROM="
set /p FROM=" Folder data lama (contoh E:\data) : "
if "%FROM%"=="" goto :eof
echo.
echo  ID unit: momo, ume, kaki, biwa, nashi, yuzu, mikan, ringo
set "UNIT="
set /p UNIT=" Masukkan ke unit : "
if "%UNIT%"=="" goto :eof
echo.
node tools\import-json.js --from "%FROM%" --unit %UNIT%
echo.
pause
