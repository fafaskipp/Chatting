# Memasang 介護日記 8ユニット版 di Linux

Panduan ini untuk memakai **PC, mini PC, atau server dengan Linux** sebagai server 介護日記 untuk 8 unit. Untuk Raspberry Pi, lihat [SETUP-RASPBERRY-PI.md](SETUP-RASPBERRY-PI.md); untuk Windows, lihat [SETUP-WINDOWS.md](SETUP-WINDOWS.md).

Setelah terpasang:
- Komputer menyala → server jalan sendiri, tanpa perlu login ke desktop atau membuka terminal.
- Kalau server berhenti karena error, server hidup lagi otomatis dalam 5 detik.
- Semua tetap **offline**: HP, iPad, dan PC staf membuka `http://ALAMAT-IP:3000` lewat Wi-Fi/LAN fasilitas, lalu login.
- Tidak perlu `npm install`. Database SQLite sudah ada di dalam Node.js.

## Distro yang didukung

| Distro | Keterangan |
|---|---|
| **Ubuntu 22.04 / 24.04 / 26.04** (Desktop atau Server) | Disarankan. Skrip pemasangan diuji di Linux 64-bit (x86_64). |
| Debian 12 / 13, Linux Mint 21 / 22 | Sama seperti Ubuntu. |
| Distro lain dengan systemd (Fedora, openSUSE, Arch, …) | Biasanya bisa. Firewall `ufw` dan `firewalld` dibuka otomatis. Nama paket di contoh perintah bisa berbeda. |

Spesifikasi minimal: CPU 64-bit (Intel/AMD atau ARM64), RAM 2 GB (**4 GB kalau memakai terjemahan otomatis**), sisa disk 10 GB. Sebaiknya pakai SSD.

> Paket `nodejs` bawaan Ubuntu/Debian biasanya terlalu lama (v18/v20). Skrip di bawah memasang Node.js LTS resmi dari nodejs.org ke `/usr/local`, tanpa mengganggu paket sistem.

---

## Langkah 1 — Siapkan komputer

1. Pasang Linux seperti biasa. Untuk komputer yang hanya menjadi server, **Ubuntu Server** sudah cukup (tanpa desktop).
2. Sambungkan komputer ke router dengan **kabel LAN** (lebih stabil daripada Wi-Fi).
3. Buka **Terminal** (di Ubuntu Desktop: `Ctrl + Alt + T`), atau masuk lewat SSH dari komputer lain: `ssh NAMA-PENGGUNA@ALAMAT-IP`.
4. Pasang alat yang dibutuhkan:
   ```
   sudo apt update
   sudo apt install -y curl unzip xz-utils
   ```
   (Fedora: `sudo dnf install -y curl unzip xz`)

> Pakai **akun pengguna biasa**, jangan login sebagai `root`. Server akan dijalankan sebagai pengguna yang menjalankan `sudo`.

## Langkah 2 — Ambil aplikasinya

### A. Dengan internet

```
cd ~
curl -L -o kaigo.zip https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip
unzip -q kaigo.zip
mv Chatting-kaigo-multi-unit KaigoNikki
rm kaigo.zip
```

### B. Tanpa internet

Di komputer lain yang punya internet:
1. Unduh ZIP aplikasi dari link di atas.
2. Unduh Node.js dari https://nodejs.org/dist/latest-v24.x/:
   - PC biasa (Intel/AMD): **`node-v24.…-linux-x64.tar.xz`**
   - Komputer ARM 64-bit: **`node-v24.…-linux-arm64.tar.xz`**

   (Cek jenis CPU dengan perintah `uname -m`: `x86_64` = x64, `aarch64` = arm64.)
3. Salin kedua file ke flashdisk, lalu di komputer server:
   ```
   cd ~
   unzip -q /media/$USER/NAMA-FLASHDISK/kaigo-multi-unit.zip
   mv Chatting-kaigo-multi-unit KaigoNikki
   cp /media/$USER/NAMA-FLASHDISK/node-v24.*-linux-*.tar.xz KaigoNikki/
   ```
   Di Ubuntu Desktop, flashdisk otomatis muncul di `/media/NAMA-PENGGUNA/…`. Di Ubuntu Server, pasang flashdisk dulu (lihat "Memasang flashdisk" di bawah).

## Langkah 3 — Jalankan pemasangan (sekali saja)

```
cd ~/KaigoNikki
sudo bash setup-linux.sh
```

Skrip ini:
1. Memasang **Node.js LTS** kalau belum ada atau terlalu lama: mengunduh dari nodejs.org dan mengecek sidik jari filenya, atau memakai file `.tar.xz` yang sudah dibawa.
2. Membuat **layanan otomatis** `kaigo-nikki` (systemd): server jalan sendiri setiap komputer menyala dan hidup lagi kalau berhenti.
3. Membuat file pengaturan `/etc/default/kaigo-nikki`.
4. Membuka port 3000 di firewall, kalau `ufw` atau `firewalld` aktif.
5. Menampilkan alamat aplikasi, misalnya `http://192.168.1.20:3000`.

Skrip ini aman dijalankan lagi kapan saja, misalnya setelah update. Data tidak diubah.

## Langkah 4 — Buka dari HP / iPad / PC

1. Buka alamat dari Langkah 3 di browser perangkat yang tersambung ke jaringan yang sama.
2. Muncul **halaman login**. Login pertama: ID dan password sama, misalnya `momo` / `momo`, `nurse` / `nurse`, `care` / `care`.
3. **Segera ganti semua password awal** (lihat README, bagian Login).
4. Perangkat di tiap unit bisa langsung membuka alamat unitnya, misalnya `http://ALAMAT-IP:3000/u/momo/`. Setelah login, tombol 📱 menampilkan QR code alamat itu.

**Atur IP tetap:** di pengaturan router, buat *DHCP reservation* untuk komputer server, supaya alamatnya tidak berubah.

## Langkah 5 — Supaya komputer tidak tidur (Ubuntu Desktop / laptop)

Server harus menyala 24 jam. Di komputer dengan desktop, matikan sleep/suspend:

```
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
```

Untuk laptop, supaya tidak tidur saat layar ditutup: buka `sudo nano /etc/systemd/logind.conf`, ubah baris `#HandleLidSwitch=suspend` menjadi `HandleLidSwitch=ignore`, simpan, lalu restart komputer.

(Untuk membatalkan: `sudo systemctl unmask sleep.target suspend.target hibernate.target hybrid-sleep.target`.)

---

## Pindah data dari PC Windows atau versi lama

1. Di komputer lama: **hentikan server** (tutup jendela hitam), lalu salin folder `data` (dan `units.json` kalau nama unit pernah diubah) ke flashdisk.
2. Di komputer Linux:
   ```
   sudo systemctl stop kaigo-nikki
   mv ~/KaigoNikki/data ~/KaigoNikki/data-kosong
   cp -r /media/$USER/NAMA-FLASHDISK/data ~/KaigoNikki/data
   cd ~/KaigoNikki && sudo bash setup-linux.sh
   ```
   `setup-linux.sh` membetulkan pemilik file lalu menyalakan server lagi.
3. Data versi lama yang masih berupa JSON (`db.json`, `accounts.json`) dipindahkan otomatis ke SQLite saat server menyala. Password lama tetap berlaku.
4. Data dari **versi lama satu unit per server**: `node tools/import-unit.js /media/$USER/NAMA-FLASHDISK/data-lama momo` (sekali per unit, server dalam keadaan berhenti).
5. Cek di browser, lalu hapus folder `data-kosong`.

## Memasang flashdisk (Ubuntu Server / tanpa desktop)

```
lsblk -o NAME,SIZE,LABEL,MOUNTPOINT
```

Cari flashdisk dari ukurannya, misalnya `sdb1` berukuran 29G. **Jangan pilih disk sistem** (partisi yang terpasang di `/`). Lalu:

```
sudo mkdir -p /mnt/usb
sudo mount /dev/sdb1 /mnt/usb
```

Sebelum mencabut: `sudo umount /mnt/usb`. Di Ubuntu Desktop, flashdisk terpasang otomatis di `/media/NAMA-PENGGUNA/…`; cabut lewat tombol ⏏ di file manager.

## Backup

- **Otomatis:** setiap hari server membuat salinan setiap database (8 unit, perawat, login) di folder `backups` masing-masing (disimpan 30 hari). Salinan ini ada di disk yang sama, jadi tetap perlu backup ke flashdisk.
- **Ke flashdisk** (disarankan seminggu sekali; aman dilakukan walaupun server sedang berjalan):
  ```
  bash ~/KaigoNikki/backup.sh /media/$USER/NAMA-FLASHDISK
  ```
  (Ubuntu Server: `sudo bash ~/KaigoNikki/backup.sh /mnt/usb`.)

  Hasilnya di flashdisk:
  - `kaigo-backup-TANGGAL-JAM/`: semua database (`units/<id>/kaigo.db`, `nurse/kaigo.db`, `system.db`) ditambah `units.json`
  - `kaigo-uploads/`: foto dan video (setiap kali hanya file baru yang disalin)

**Backup otomatis ke flashdisk setiap malam (opsional).** Kalau flashdisk selalu tercolok dan terpasang di tempat yang sama, misalnya `/mnt/usb`:
```
sudo crontab -e
```
Tambahkan baris ini (backup jam 02:30 setiap hari):
```
30 2 * * * bash /home/NAMA-PENGGUNA/KaigoNikki/backup.sh /mnt/usb > /var/log/kaigo-backup.log 2>&1
```

**Memulihkan semuanya dari backup flashdisk:**
```
sudo systemctl stop kaigo-nikki
cd ~/KaigoNikki/data
find . -name '*.db-wal' -o -name '*.db-shm' | xargs -r rm -f
cp -r /media/$USER/NAMA-FLASHDISK/kaigo-backup-TANGGAL-JAM/. ~/KaigoNikki/data/
mv ~/KaigoNikki/data/units.json ~/KaigoNikki/units.json
cp -r /media/$USER/NAMA-FLASHDISK/kaigo-uploads/. ~/KaigoNikki/data/
cd ~/KaigoNikki && sudo bash setup-linux.sh
```

**Memulihkan satu unit saja** (misalnya `momo`) dari backup harian otomatis:
```
sudo systemctl stop kaigo-nikki
ls ~/KaigoNikki/data/units/momo/backups/
cd ~/KaigoNikki/data/units/momo
rm -f kaigo.db-wal kaigo.db-shm
cp backups/kaigo-TANGGAL.db kaigo.db
sudo systemctl start kaigo-nikki
```

## Update ke versi baru

```
sudo systemctl stop kaigo-nikki
cd ~
cp KaigoNikki/units.json units.json.bak
cp KaigoNikki/nurse.json nurse.json.bak 2>/dev/null
curl -L -o kaigo.zip https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip
unzip -q kaigo.zip
cp -r Chatting-kaigo-multi-unit/. KaigoNikki/
cp units.json.bak KaigoNikki/units.json
[ -f nurse.json.bak ] && cp nurse.json.bak KaigoNikki/nurse.json
rm -rf kaigo.zip Chatting-kaigo-multi-unit
cd ~/KaigoNikki && sudo bash setup-linux.sh
```

Folder `data` tidak ikut tertimpa, karena ZIP tidak berisi folder `data`. `units.json` (daftar unit) dan `nurse.json` (pengaturan halaman perawat) disimpan dulu lalu dikembalikan. Sebaiknya backup ke flashdisk dulu sebelum update.

## Terjemahan otomatis (opsional)

Butuh Python 3.10–3.15, RAM tambahan 1–2 GB, dan internet ±600 MB sekali saja. Di PC biasa, satu catatan diterjemahkan dalam ±5 detik.

```
sudo apt install -y python3 python3-venv
cd ~/KaigoNikki/translator
bash setup-translator.sh
sudo systemctl restart kaigo-nikki
```

(Jalankan `setup-translator.sh` **tanpa** `sudo`. Fedora: `sudo dnf install -y python3`.)

**Komputer tanpa internet:** di komputer Linux lain yang punya internet, dengan jenis CPU dan versi Python yang sama, jalankan `cd translator && bash make-offline-bundle.sh`. Salin folder `translator/wheels` dan `translator/model` yang dihasilkan ke komputer server, lalu jalankan `bash setup-translator.sh` di sana.

**Mematikan terjemahan:** `sudo nano /etc/default/kaigo-nikki`, hapus tanda `#` di depan `KAIGO_TRANSLATE=off`, simpan, lalu `sudo systemctl restart kaigo-nikki`.

## Pengaturan

File `/etc/default/kaigo-nikki`:

| Baris | Arti |
|---|---|
| `PORT=3000` | Port aplikasi. Kalau diubah, jalankan lagi `sudo bash setup-linux.sh` supaya firewall ikut dibuka. |
| `SLOTS=10` | Jumlah slot pasien per unit |
| `DATA_DIR=…` | Lokasi folder data (bawaan: `~/KaigoNikki/data`) |
| `UNITS_FILE=…` | Lokasi daftar unit (bawaan: `~/KaigoNikki/units.json`) |
| `KAIGO_TRANSLATE=off` | Mematikan terjemahan otomatis |

Hapus tanda `#` di depan baris yang ingin dipakai. Setelah mengubah: `sudo systemctl restart kaigo-nikki`.

## Menjalankan tanpa layanan otomatis (untuk mencoba)

Kalau hanya ingin mencoba tanpa memasang layanan otomatis (Node.js 22.13 ke atas sudah terpasang):

```
cd ~/KaigoNikki
./start.sh
```

Tutup dengan `Ctrl + C`. Jangan jalankan bersamaan dengan layanan `kaigo-nikki`, karena port 3000 akan bentrok.

## Perintah berguna

| Perintah | Fungsi |
|---|---|
| `systemctl status kaigo-nikki` | Lihat apakah server berjalan |
| `sudo systemctl restart kaigo-nikki` | Jalankan ulang server |
| `sudo systemctl stop kaigo-nikki` | Hentikan server (misalnya sebelum memulihkan data) |
| `journalctl -u kaigo-nikki -f` | Lihat log server langsung (Ctrl+C untuk keluar) |
| `journalctl -u kaigo-nikki -n 100 --no-pager` | 100 baris log terakhir |
| `hostname -I` | Lihat alamat IP komputer |
| `df -h ~` | Sisa ruang disk |
| `node tools/reset-password.js care` | Kembalikan password akun `care` ke password awal (di folder aplikasi, **tanpa** `sudo`; server boleh tetap menyala) |
| `sudo bash setup-linux.sh --uninstall` | Hapus layanan otomatis (data tidak dihapus) |

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| Ikon menu (📅 👤 ⚙️ …) tidak muncul / berupa kotak di browser Pi atau Linux | Versi ini sudah membawa font emoji sendiri, jadi cukup **update aplikasi** lalu muat ulang halaman (Ctrl+Shift+R). Agar emoji di seluruh sistem juga tampil, pasang font: `sudo apt install -y fonts-noto-color-emoji fonts-noto-cjk`, lalu tutup dan buka lagi browsernya. |
| HP/iPad tidak bisa membuka alamat | Pastikan jaringannya sama. Cek alamat dengan `hostname -I` dan server dengan `systemctl status kaigo-nikki`. Kalau memakai firewall selain ufw/firewalld, buka port 3000/TCP secara manual. |
| `systemctl status` menunjukkan *failed* | Lihat penyebabnya: `journalctl -u kaigo-nikki -n 50 --no-pager`. Foto layar dan kirimkan. |
| "Port 3000 sudah dipakai" di log | Ada server lain di port itu, misalnya `./start.sh` yang dijalankan manual. Tutup yang manual, atau ganti `PORT` di `/etc/default/kaigo-nikki`. |
| "Versi Node.js terlalu lama" | Jalankan lagi `sudo bash setup-linux.sh`; Node.js baru akan dipasang di `/usr/local`. |
| "Folder aplikasi dimiliki root" saat pemasangan | Aplikasi diekstrak dengan `sudo`. Betulkan: `sudo chown -R $USER: ~/KaigoNikki`, lalu jalankan skrip lagi. |
| Server gagal jalan setelah menjalankan perintah dengan `sudo` (`permission denied` / `readonly database` di log) | Jalankan `cd ~/KaigoNikki && sudo bash setup-linux.sh` untuk membetulkan pemilik file. |
| Fedora/RHEL: layanan gagal dengan `Permission denied` padahal pemilik file benar | Kemungkinan SELinux memblokir layanan yang membaca folder rumah. Pindahkan aplikasi ke `/opt/KaigoNikki` (pemiliknya pengguna biasa), lalu jalankan `sudo bash setup-linux.sh` dari sana. |
| `database rusak` di log | Server otomatis memulihkan database itu dari backup harian terbarunya. Cek datanya di browser. Kalau ada yang hilang, pulihkan dari backup flashdisk. |
| Lupa password (termasuk `care`) | `cd ~/KaigoNikki && node tools/reset-password.js care` → password kembali sama dengan ID. |
