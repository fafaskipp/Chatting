#!/bin/bash
# Kaigo Nikki — backup ke flashdisk / folder lain (Linux, Raspberry Pi, Mac)
#   ./backup.sh /media/usb
# Membuat folder kaigo-backup-TANGGAL-JAM berisi:
#   kaigo.db  — salinan database yang utuh (aman dibuat walaupun server sedang berjalan)
# dan foto/video di folder kaigo-uploads (hanya file baru yang disalin setiap kali).
# Untuk memulihkan: matikan server, salin kaigo.db ke folder data dan isi kaigo-uploads ke data/uploads,
# lalu nyalakan server.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${DATA_DIR:-$APP_DIR/data}"
TARGET="${1:-}"

die() {
  printf '\n  [!] %s\n\n' "$*" >&2
  exit 1
}
[ -n "$TARGET" ] || die "Tulis folder tujuan. Contoh:  ./backup.sh /media/usb"
[ -d "$TARGET" ] || die "Folder $TARGET tidak ada. Apakah flashdisk sudah dipasang (mount)?"
[ -f "$DATA_DIR/kaigo.db" ] || die "Database $DATA_DIR/kaigo.db tidak ditemukan."
NODE="$(command -v node || true)"
[ -n "$NODE" ] || NODE=/usr/local/bin/node
[ -x "$NODE" ] || die "Node.js tidak ditemukan."

DEST="$TARGET/kaigo-backup-$(date +%Y-%m-%d-%H%M)"
mkdir -p "$DEST"
echo "  Membuat salinan database..."
"$NODE" --no-warnings -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.argv[1], { readOnly: true });
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("VACUUM INTO \x27" + process.argv[2].replace(/\x27/g, "\x27\x27") + "\x27");
  db.close();
' "$DATA_DIR/kaigo.db" "$DEST/kaigo.db"

if [ -d "$DATA_DIR/uploads" ]; then
  echo "  Menyalin foto dan video..."
  # Foto/video tidak pernah diubah setelah disimpan, jadi rsync cukup menyalin yang baru
  if command -v rsync > /dev/null; then
    mkdir -p "$TARGET/kaigo-uploads"
    rsync -a "$DATA_DIR/uploads/" "$TARGET/kaigo-uploads/"
    echo "      (foto/video disimpan bersama di $TARGET/kaigo-uploads)"
  else
    cp -a "$DATA_DIR/uploads" "$DEST/uploads"
  fi
fi
sync
echo ""
echo "  Selesai: $DEST"
du -sh "$DEST" 2> /dev/null | sed 's/^/  Ukuran database: /'
echo "  Sebelum mencabut flashdisk jalankan:  sudo umount $TARGET"
