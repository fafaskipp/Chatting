#!/bin/bash
# Kaigo Nikki 8 unit (介護日記) — pemasangan di Linux dan Raspberry Pi
# (Ubuntu, Debian, Linux Mint, Raspberry Pi OS; distro lain dengan systemd biasanya juga bisa)
#
#   sudo bash setup-linux.sh              pasang / perbarui (aman dijalankan berkali-kali)
#   sudo bash setup-linux.sh --uninstall  hapus layanan otomatis (data TIDAK dihapus)
#
# Panduan: SETUP-LINUX.md (PC/server Linux) dan SETUP-RASPBERRY-PI.md (Raspberry Pi)
#
# Yang dilakukan:
#   1. Memasang Node.js (versi LTS) kalau belum ada atau terlalu lama.
#      Tanpa internet: taruh file node-vXX-linux-arm64.tar.xz di folder ini (lihat SETUP-RASPBERRY-PI.md).
#   2. Membuat layanan systemd "kaigo-nikki": server jalan sendiri saat komputer menyala
#      dan hidup lagi otomatis kalau berhenti.
#   3. Membuka port di firewall (hanya kalau ufw atau firewalld aktif).
#   4. Menampilkan alamat yang dibuka dari HP / iPad / PC lain.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE=kaigo-nikki
PREFIX="${PREFIX:-/usr/local}"                       # tempat memasang Node.js
SYSTEMD_DIR="${SYSTEMD_DIR:-/etc/systemd/system}"
ENV_FILE="${ENV_FILE:-/etc/default/kaigo-nikki}"
MIN_MAJOR=22
MIN_MINOR=13

say() { printf '%s\n' "$*"; }
step() { printf '\n  [%s] %s\n' "$1" "$2"; }
die() {
  printf '\n  [!] %s\n\n' "$*" >&2
  exit 1
}

if [ "$(id -u)" -ne 0 ]; then
  die "Jalankan dengan sudo:  sudo bash setup-linux.sh"
fi

have_systemd() { [ -d /run/systemd/system ] && command -v systemctl > /dev/null; }

# ---------- hapus layanan ----------
if [ "${1:-}" = "--uninstall" ]; then
  if have_systemd; then
    systemctl disable --now "$SERVICE" 2> /dev/null || true
  fi
  rm -f "$SYSTEMD_DIR/$SERVICE.service"
  have_systemd && systemctl daemon-reload
  say ""
  say "  Layanan $SERVICE dihapus. Folder data ($APP_DIR/data) TIDAK dihapus."
  say "  Pengaturan $ENV_FILE dibiarkan; hapus manual kalau tidak dipakai lagi."
  exit 0
fi

# Layanan dijalankan sebagai pengguna biasa (yang memanggil sudo), bukan root
RUN_USER="${KAIGO_USER:-${SUDO_USER:-}}"
if [ -z "$RUN_USER" ] || [ "$RUN_USER" = "root" ]; then
  RUN_USER="$(stat -c '%U' "$APP_DIR")"
fi
[ "$RUN_USER" = "root" ] && die "Folder aplikasi dimiliki root. Taruh aplikasi di folder rumah pengguna biasa (misalnya /home/pi/KaigoNikki)."
id "$RUN_USER" > /dev/null 2>&1 || die "Pengguna $RUN_USER tidak ditemukan."
RUN_GROUP="$(id -gn "$RUN_USER")"

[ -f "$APP_DIR/server.js" ] || die "server.js tidak ada di $APP_DIR. Jalankan skrip ini dari folder aplikasi."

say ""
say "  === Pemasangan Kaigo Nikki (8 unit) di Linux ==="
say "  Folder aplikasi : $APP_DIR"
say "  Dijalankan oleh : $RUN_USER"

# ---------- 1. Node.js ----------
step 1/4 "Memeriksa Node.js..."

node_ok() {
  local bin="$1"
  [ -x "$bin" ] || bin="$(command -v "$1" 2> /dev/null || true)"
  [ -n "$bin" ] || return 1
  "$bin" -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>$MIN_MAJOR||(a===$MIN_MAJOR&&b>=$MIN_MINOR)?0:1)" 2> /dev/null
}

case "$(uname -m)" in
  aarch64 | arm64) ARCH=arm64 ;;
  armv7l | armv8l) ARCH=armv7l ;;
  x86_64 | amd64) ARCH=x64 ;;
  armv6l) die "Raspberry Pi ini (ARMv6, misalnya Pi Zero/Pi 1) tidak didukung Node.js versi baru. Pakai Raspberry Pi 4 atau 5." ;;
  *) die "Jenis CPU $(uname -m) tidak dikenal." ;;
esac
if [ "$ARCH" = armv7l ]; then
  say "      Catatan: sistem ini 32-bit. Disarankan Raspberry Pi OS 64-bit (lebih cepat, Node.js lebih lama didukung)."
fi

NODE_BIN=""
if node_ok "$PREFIX/bin/node"; then
  NODE_BIN="$PREFIX/bin/node"
elif node_ok node; then
  NODE_BIN="$(command -v node)"
fi

install_node_tarball() {
  local tarball="$1"
  local name
  name="$(basename "$tarball" .tar.xz)"
  mkdir -p "$PREFIX/lib/nodejs"
  rm -rf "$PREFIX/lib/nodejs/$name"
  tar -xJf "$tarball" -C "$PREFIX/lib/nodejs"
  [ -x "$PREFIX/lib/nodejs/$name/bin/node" ] || die "File $tarball bukan Node.js yang benar."
  mkdir -p "$PREFIX/bin"
  for b in node npm npx corepack; do
    [ -e "$PREFIX/lib/nodejs/$name/bin/$b" ] && ln -sfn "$PREFIX/lib/nodejs/$name/bin/$b" "$PREFIX/bin/$b"
  done
  NODE_BIN="$PREFIX/bin/node"
}

if [ -n "$NODE_BIN" ]; then
  say "      Node.js $("$NODE_BIN" -v) sudah terpasang ($NODE_BIN). OK"
else
  command -v xz > /dev/null || die "Program xz tidak ada. Pasang dulu:  sudo apt install xz-utils   (Fedora: sudo dnf install xz)"
  # a) Tanpa internet: file yang sudah dibawa ke folder aplikasi
  LOCAL_TARBALL="$(ls -1 "$APP_DIR"/node-v*-linux-"$ARCH".tar.xz 2> /dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$LOCAL_TARBALL" ]; then
    say "      Memasang dari file $(basename "$LOCAL_TARBALL") (tanpa internet)..."
    install_node_tarball "$LOCAL_TARBALL"
  else
    # b) Dengan internet: unduh dari nodejs.org dan cek sidik jarinya (SHA-256)
    command -v curl > /dev/null || die "Program curl tidak ada. Pasang dulu:  sudo apt install curl   (Fedora: sudo dnf install curl)"
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT
    FILE=""
    for LINE in latest-v24.x latest-v22.x; do # Node 24 tidak ada untuk 32-bit (armv7l) → pakai 22
      if curl -fsSL "https://nodejs.org/dist/$LINE/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt" 2> /dev/null; then
        FILE="$(grep -oE "node-v[0-9.]+-linux-$ARCH\.tar\.xz" "$TMP/SHASUMS256.txt" | head -n 1 || true)"
        [ -n "$FILE" ] && break
      fi
    done
    if [ -z "$FILE" ]; then
      die "Tidak bisa mengunduh Node.js (tidak ada internet?).
      Cara tanpa internet: di komputer lain unduh file node-vXX-linux-$ARCH.tar.xz
      dari https://nodejs.org/dist/latest-v24.x/ (32-bit: latest-v22.x), taruh di
      $APP_DIR, lalu jalankan skrip ini lagi."
    fi
    say "      Mengunduh $FILE ..."
    curl -fL --progress-bar "https://nodejs.org/dist/$LINE/$FILE" -o "$TMP/$FILE"
    (cd "$TMP" && grep " $FILE\$" SHASUMS256.txt | sha256sum -c --quiet -) || die "File unduhan rusak (SHA-256 tidak cocok). Jalankan skrip ini lagi."
    install_node_tarball "$TMP/$FILE"
  fi
  node_ok "$NODE_BIN" || die "Node.js terpasang tetapi tidak bisa dijalankan."
  say "      Node.js $("$NODE_BIN" -v) terpasang di $PREFIX/bin. OK"
fi

# ---------- 2. Folder data dan pengaturan ----------
step 2/4 "Menyiapkan folder data dan pengaturan..."
mkdir -p "$APP_DIR/data"
# -R: data yang disalin dari flashdisk dengan sudo bisa jadi milik root
chown -R "$RUN_USER:$RUN_GROUP" "$APP_DIR/data"
# Folder translator juga harus bisa ditulis (venv dan model diunduh ke sana)
if [ -d "$APP_DIR/translator" ]; then chown -R "$RUN_USER:$RUN_GROUP" "$APP_DIR/translator"; fi

if [ ! -f "$ENV_FILE" ]; then
  mkdir -p "$(dirname "$ENV_FILE")"
  cat > "$ENV_FILE" << 'EOF'
# Pengaturan server Kaigo Nikki. Setelah mengubah file ini jalankan:
#   sudo systemctl restart kaigo-nikki
#
# Port (alamat menjadi http://ALAMAT-IP:3000)
PORT=3000
# Jumlah slot pasien per unit
#SLOTS=10
# Daftar unit (bawaan: units.json di folder aplikasi)
#UNITS_FILE=/home/pi/KaigoNikki/units.json
# Lokasi data (bawaan: folder data di dalam folder aplikasi)
#DATA_DIR=/home/pi/kaigo-data
# Terjemahan otomatis: off = mati. Di Raspberry Pi terjemahan lambat (±20–40 detik per catatan).
#KAIGO_TRANSLATE=off
EOF
  say "      Pengaturan dibuat: $ENV_FILE"
else
  say "      Pengaturan lama dipakai: $ENV_FILE"
fi
PORT="$(sed -n 's/^PORT=\([0-9][0-9]*\).*/\1/p' "$ENV_FILE" | tail -n 1)"
PORT="${PORT:-3000}"

# ---------- 3. Layanan systemd ----------
step 3/4 "Membuat layanan otomatis ($SERVICE)..."
mkdir -p "$SYSTEMD_DIR"
cat > "$SYSTEMD_DIR/$SERVICE.service" << EOF
[Unit]
Description=Kaigo Nikki 8 unit (介護日記) server
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_GROUP
WorkingDirectory=$APP_DIR
EnvironmentFile=-$ENV_FILE
ExecStart=$NODE_BIN $APP_DIR/server.js
# Hidup lagi otomatis kalau berhenti
Restart=always
RestartSec=5
# Beri waktu menutup database dengan rapi
KillSignal=SIGTERM
TimeoutStopSec=20
# Keamanan dasar
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

if have_systemd; then
  systemctl daemon-reload
  systemctl enable "$SERVICE" > /dev/null 2>&1
  systemctl restart "$SERVICE"
  sleep 3
  if systemctl is-active --quiet "$SERVICE"; then
    say "      Layanan berjalan dan akan jalan otomatis setiap komputer menyala. OK"
  else
    say "      [!] Layanan belum berjalan. Lihat pesan error dengan:"
    say "          journalctl -u $SERVICE -n 50 --no-pager"
  fi
else
  say "      [!] systemd tidak ditemukan. File layanan dibuat di $SYSTEMD_DIR/$SERVICE.service,"
  say "          tetapi tidak dijalankan. Jalankan server manual dengan ./start.sh"
fi

# ---------- 4. Firewall ----------
step 4/4 "Memeriksa firewall..."
if command -v ufw > /dev/null && ufw status 2> /dev/null | grep -q "Status: active"; then
  ufw allow "$PORT/tcp" comment 'Kaigo Nikki' > /dev/null
  say "      Port $PORT dibuka di ufw. OK"
elif command -v firewall-cmd > /dev/null && firewall-cmd --state > /dev/null 2>&1; then
  firewall-cmd --quiet --permanent --add-port="$PORT/tcp" && firewall-cmd --quiet --reload
  say "      Port $PORT dibuka di firewalld. OK"
else
  say "      Tidak ada firewall aktif. OK"
fi

# ---------- selesai ----------
say ""
say "  === Selesai ==="
say ""
say "  Buka alamat ini dari HP / iPad / komputer lain di jaringan yang sama:"
for ip in $(hostname -I 2> /dev/null); do
  case "$ip" in *:*) continue ;; esac
  say "      http://$ip:$PORT"
done
say "      http://$(hostname).local:$PORT   (bisa dipakai di iPhone/iPad/Mac/Windows)"
say ""
say "  Halaman pertama berisi daftar unit dan login (ID dan password awal sama, misalnya momo / momo)."
say ""
say "  Perintah berguna:"
say "      systemctl status $SERVICE        lihat status"
say "      sudo systemctl restart $SERVICE  jalankan ulang"
say "      journalctl -u $SERVICE -f        lihat log (Ctrl+C untuk keluar)"
say ""
