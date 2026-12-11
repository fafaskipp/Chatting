#!/bin/bash
# Kaigo Nikki 8 unit — backup ke flashdisk / folder lain (Linux, Raspberry Pi, Mac)
#   ./backup.sh /mnt/usb
# Membuat folder kaigo-backup-TANGGAL-JAM yang susunannya sama dengan folder data:
#   units/<id>/kaigo.db, nurse/kaigo.db, system.db  — salinan database yang utuh
#     (aman dibuat walaupun server sedang berjalan)
# Foto dan video disalin ke folder kaigo-uploads di flashdisk (hanya file baru yang disalin setiap kali).
#
# Memulihkan: matikan server, salin isi kaigo-backup-…/ ke folder data (timpa), salin isi kaigo-uploads/
# ke folder data (units/<id>/uploads, nurse/uploads), hapus file *.db-wal dan *.db-shm di folder data,
# lalu nyalakan server. Lihat SETUP-RASPBERRY-PI.md.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${DATA_DIR:-$APP_DIR/data}"
TARGET="${1:-}"

die() {
  printf '\n  [!] %s\n\n' "$*" >&2
  exit 1
}
[ -n "$TARGET" ] || die "Tulis folder tujuan. Contoh:  ./backup.sh /mnt/usb"
[ -d "$TARGET" ] || die "Folder $TARGET tidak ada. Apakah flashdisk sudah dipasang (mount)?"
[ -d "$DATA_DIR" ] || die "Folder data $DATA_DIR tidak ditemukan."
NODE="$(command -v node || true)"
[ -n "$NODE" ] || NODE=/usr/local/bin/node
[ -x "$NODE" ] || die "Node.js tidak ditemukan."

DEST="$TARGET/kaigo-backup-$(date +%Y-%m-%d-%H%M%S)"
mkdir -p "$DEST"

# Semua database: units/*/kaigo.db, nurse/kaigo.db, system.db (bukan folder backups)
mapfile -t DBS < <(cd "$DATA_DIR" && find . -name '*.db' -not -path '*/backups/*' -not -name '*.before-import-*' -not -name '*.broken-*' | sed 's|^\./||' | sort)
[ "${#DBS[@]}" -gt 0 ] || die "Tidak ada database (*.db) di $DATA_DIR."

echo "  Membuat salinan ${#DBS[@]} database..."
for rel in "${DBS[@]}"; do
  mkdir -p "$DEST/$(dirname "$rel")"
  "$NODE" --no-warnings -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    db.exec("PRAGMA busy_timeout = 10000");
    db.exec("VACUUM INTO \x27" + process.argv[2].replace(/\x27/g, "\x27\x27") + "\x27");
    db.close();
  ' "$DATA_DIR/$rel" "$DEST/$rel"
  echo "      $rel"
done

echo "  Menyalin foto dan video..."
mkdir -p "$TARGET/kaigo-uploads"
(cd "$DATA_DIR" && find . -type d -name uploads -not -path '*/backups/*') | sed 's|^\./||' | while read -r dir; do
  mkdir -p "$TARGET/kaigo-uploads/$dir"
  # Foto/video tidak pernah diubah setelah disimpan, jadi cukup menyalin yang belum ada
  if command -v rsync > /dev/null; then
    rsync -a "$DATA_DIR/$dir/" "$TARGET/kaigo-uploads/$dir/"
  else
    cp -a -n "$DATA_DIR/$dir/." "$TARGET/kaigo-uploads/$dir/" 2> /dev/null || cp -a "$DATA_DIR/$dir/." "$TARGET/kaigo-uploads/$dir/"
  fi
done
# Pengaturan unit juga ikut disimpan
[ -f "$APP_DIR/units.json" ] && cp "$APP_DIR/units.json" "$DEST/units.json"
sync

echo ""
echo "  Selesai: $DEST"
du -sh "$DEST" 2> /dev/null | sed 's/^/  Ukuran database: /'
du -sh "$TARGET/kaigo-uploads" 2> /dev/null | sed 's/^/  Ukuran foto\/video: /'
echo "  Sebelum mencabut flashdisk jalankan:  sudo umount $TARGET"
