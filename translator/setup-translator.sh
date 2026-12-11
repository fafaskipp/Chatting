#!/bin/bash
# Kaigo Nikki — pasang penerjemah offline di Linux / Raspberry Pi (versi Linux dari setup-translator.bat)
#   cd translator && ./setup-translator.sh      (JANGAN pakai sudo)
# Butuh: Python 3.10–3.15 dan paket python3-venv. Internet ±600 MB sekali saja,
# kecuali folder wheels dan model sudah dibawa dari komputer lain (lihat make-offline-bundle.sh).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

die() {
  printf '\n  [!] %s\n\n' "$*" >&2
  exit 1
}
[ "$(id -u)" -eq 0 ] && die "Jangan jalankan dengan sudo. Jalankan sebagai pengguna biasa:  ./setup-translator.sh"

echo ""
echo "  === Pasang penerjemah offline - cukup 1 kali ==="
echo "  Folder: $PWD"

# ---------- 1. Python ----------
PY=""
for c in python3.13 python3.12 python3.11 python3.10 python3.14 python3.15 python3; do
  if command -v "$c" > /dev/null && "$c" -c 'import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 15) else 1)' 2> /dev/null; then
    PY="$c"
    break
  fi
done
[ -n "$PY" ] || die "Python 3.10 - 3.15 tidak ditemukan. Pasang dengan:  sudo apt install python3 python3-venv"
echo "  Python yang dipakai: $("$PY" --version)"

MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2> /dev/null || echo 0)
if [ "$MEM_MB" -gt 0 ] && [ "$MEM_MB" -lt 3500 ]; then
  echo ""
  echo "  [!] Peringatan: RAM komputer ini hanya ${MEM_MB} MB. Penerjemah butuh 1-2 GB."
  echo "      Disarankan Raspberry Pi 4 dengan RAM 4 GB atau lebih (lebih baik 8 GB)."
fi

# ---------- 2. venv ----------
if [ ! -x venv/bin/python ]; then
  rm -rf venv
  echo "  [1/3] Membuat lingkungan Python (venv)..."
  "$PY" -m venv venv || die "Gagal membuat venv. Pasang dulu:  sudo apt install python3-venv   lalu jalankan lagi."
fi

# ---------- 3. Komponen ----------
echo "  [2/3] Memasang komponen - beberapa menit..."
if [ -d wheels ]; then
  venv/bin/python -m pip install --no-deps --no-index --find-links wheels -r requirements.txt \
    || die "Gagal memasang dari folder wheels. Versi Python dan jenis komputer (ARM 64-bit) harus sama dengan komputer yang membuat wheels."
else
  venv/bin/python -m pip install --upgrade pip
  venv/bin/python -m pip install --no-deps --only-binary=:all: -r requirements.txt \
    || die "Gagal memasang komponen. Cek koneksi internet."
fi

# ---------- 4. Model ----------
echo "  [3/3] Mengunduh model terjemahan - sekitar 600 MB..."
venv/bin/python download_model.py || die "Model gagal diunduh. Jalankan skrip ini lagi untuk melanjutkan unduhan."

# ---------- 5. Tes ----------
echo ""
echo "  Mengetes terjemahan (di Raspberry Pi bisa butuh 1 menit)..."
venv/bin/python translate_server.py --selftest || die "Tes terjemahan gagal. Foto layar ini dan kirimkan."

echo ""
echo "  Selesai! Jalankan ulang server supaya terjemahan aktif:"
echo "      sudo systemctl restart kaigo-nikki"
echo "  (atau tutup lalu jalankan lagi ./start.sh kalau tidak memakai layanan otomatis)"
echo ""
