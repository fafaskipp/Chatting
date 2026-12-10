#!/bin/bash
# Kaigo Nikki — siapkan paket penerjemah untuk Raspberry Pi TANPA internet.
# Jalankan di Raspberry Pi lain (atau komputer Linux ARM 64-bit) yang PUNYA internet,
# dengan versi Python yang SAMA dengan Pi tujuan:
#   cd translator && ./make-offline-bundle.sh
# Hasil: folder wheels (komponen Python) dan model (model terjemahan, ±600 MB).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
PY="$(command -v python3)" || { echo "  [!] python3 tidak ditemukan"; exit 1; }
echo "  Python: $("$PY" --version) / CPU: $(uname -m)  - Pi tujuan harus sama."
echo "  [1/2] Mengunduh komponen Python ke folder wheels..."
"$PY" -m pip download --no-deps --only-binary=:all: -r requirements.txt -d wheels
echo "  [2/2] Mengunduh model terjemahan (±600 MB)..."
"$PY" download_model.py
echo ""
echo "  Selesai. Salin folder translator/wheels dan translator/model ke Pi tujuan,"
echo "  lalu di sana jalankan:  cd translator && ./setup-translator.sh"
