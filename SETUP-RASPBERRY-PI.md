# Memasang 介護日記 8ユニット版 di Raspberry Pi

Panduan ini untuk memakai **satu Raspberry Pi 4** (atau Pi 5) sebagai server 介護日記 untuk **8 unit sekaligus**, termasuk halaman perawat dan login. Setelah terpasang:
- Pi menyala → server jalan sendiri. Tidak perlu monitor, keyboard, atau jendela hitam.
- Kalau server berhenti karena error, server hidup lagi otomatis dalam 5 detik.
- Semua tetap **offline**: HP, iPad, dan PC staf membuka `http://ALAMAT-IP-PI:3000` lewat Wi-Fi fasilitas, lalu login.
- Kapasitas: di uji beban, server menangani 100 pengguna sekaligus di 8 unit dengan respons 1–2 ms (di komputer cloud). Pi 4 kira-kira 4–6 kali lebih lambat, jadi masih jauh di bawah 0,1 detik. Yang biasanya membatasi justru jaringan Wi-Fi: untuk ±100 perangkat pakai access point kelas kantor, bukan router rumahan.

Untuk PC Windows, lihat [SETUP-WINDOWS.md](SETUP-WINDOWS.md).

---

## Perangkat yang dibutuhkan (1 set untuk seluruh fasilitas)

| Barang | Keterangan |
|---|---|
| Raspberry Pi 4 | RAM **4 GB** cukup. RAM **8 GB** kalau ingin terjemahan otomatis. |
| **SSD + adaptor USB 3.0** (120–250 GB) | **Wajib disarankan.** Jangan menyimpan data di kartu microSD: kartu SD mudah rusak kalau sering ditulisi atau listrik mati mendadak. |
| Adaptor listrik resmi 5V 3A (USB-C) | Adaptor HP biasa sering kurang kuat, sehingga Pi bisa restart sendiri. |
| UPS kecil atau UPS HAT | Supaya Pi tidak mati mendadak saat listrik padam. |
| Kabel LAN | Sambungkan Pi ke router/switch. **Jangan pakai Wi-Fi bawaan Pi** untuk server. |
| Casing dengan heatsink/kipas | Pi 4 melambat sendiri kalau terlalu panas. |
| Flashdisk USB | Untuk backup. |
| PC/laptop (sekali saja) | Untuk menulis sistem operasi ke SSD. |

---

## Langkah 1 — Tulis sistem operasi ke SSD (di PC, sekali saja)

1. Di PC, unduh dan pasang **Raspberry Pi Imager** dari https://www.raspberrypi.com/software/
2. Sambungkan SSD (dengan adaptor USB) ke PC.
3. Buka Raspberry Pi Imager:
   - **Device:** Raspberry Pi 4
   - **OS:** *Raspberry Pi OS (other)* → **Raspberry Pi OS Lite (64-bit)**
   - **Storage:** pilih SSD tadi (cek ukurannya, jangan sampai salah pilih disk)
4. Klik **Next** → **Edit settings**:
   - **Hostname:** huruf kecil tanpa spasi, misalnya `kaigo`
   - **Username / password:** misalnya `kaigo` dan password yang kuat. **Catat dan simpan.**
   - Wi-Fi: **kosongkan** (Pi memakai kabel LAN)
   - **Locale:** Time zone `Asia/Tokyo`, keyboard `jp` (atau sesuai keyboard yang dipakai)
   - Tab **Services:** centang **Enable SSH** → *Use password authentication*
5. **Save** → **Yes** → tunggu sampai selesai, lalu cabut SSD.

> Pi 4 yang dibeli sejak 2021 bisa langsung menyala dari SSD USB. Kalau Pi tidak mau menyala dari SSD: di Imager pilih *Misc utility images → Bootloader (Pi 4 family) → USB Boot*, tulis ke kartu microSD, colokkan ke Pi, nyalakan, tunggu ±1 menit sampai lampu hijau berkedip terus, matikan, lalu cabut kartu SD.

## Langkah 2 — Pasang dan nyalakan Pi

1. Colokkan SSD ke port USB **biru** (USB 3.0) di Pi. Tidak perlu kartu microSD.
2. Sambungkan kabel LAN dari Pi ke router fasilitas.
3. Colokkan listrik. Tunggu ±2 menit untuk penyalaan pertama.

## Langkah 3 — Masuk ke Pi dari PC

Di PC Windows yang tersambung ke jaringan yang sama: tekan `Windows + X` → **Terminal** (atau PowerShell), lalu ketik:

```
ssh kaigo@kaigo.local
```

(ganti `kaigo` dan `kaigo` dengan username dan hostname dari Langkah 1). Ketik `yes`, lalu masukkan password. Saat mengetik password, tulisannya memang tidak muncul.

> Kalau `kaigo.local` tidak ditemukan: lihat alamat IP Pi di halaman pengaturan router (daftar perangkat), lalu `ssh kaigo@192.168.x.x`. Atau colokkan monitor dan keyboard langsung ke Pi.

Semua perintah di langkah berikutnya diketik di jendela ini.

## Langkah 4 — Ambil aplikasinya

### A. Kalau Pi tersambung ke internet (sementara)

```
cd ~
curl -L -o kaigo.zip https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip
unzip -q kaigo.zip
mv Chatting-kaigo-multi-unit KaigoNikki
rm kaigo.zip
```

(Kalau muncul `unzip: command not found`, jalankan `sudo apt install -y unzip` dulu.)

### B. Kalau Pi tidak punya internet sama sekali

Di PC yang punya internet:
1. Unduh ZIP aplikasi dari link di atas dan extract.
2. Unduh Node.js untuk Pi: buka https://nodejs.org/dist/latest-v24.x/ dan unduh file **`node-v24.…-linux-arm64.tar.xz`**. Taruh file itu **di dalam folder aplikasi** (sejajar dengan `server.js`).
3. Kirim folder aplikasi ke Pi dari Terminal/PowerShell di PC, misalnya:
   ```
   scp -r C:\KaigoNikki kaigo@kaigo.local:~/KaigoNikki
   ```
   Atau salin lewat flashdisk (lihat "Memasang flashdisk" di bawah).

## Langkah 5 — Jalankan pemasangan (sekali saja)

```
cd ~/KaigoNikki
sudo bash setup-linux.sh
```

Skrip ini:
1. Memasang **Node.js LTS**: mengunduh dari nodejs.org dan mengecek sidik jari filenya, atau memakai file `.tar.xz` yang sudah dibawa.
2. Membuat **layanan otomatis** `kaigo-nikki`: server jalan sendiri setiap Pi menyala dan hidup lagi kalau berhenti.
3. Membuka port di firewall, kalau ada firewall yang aktif.
4. Menampilkan alamat aplikasi, misalnya:
   ```
   http://192.168.1.20:3000
   http://kaigo.local:3000
   ```

Skrip ini aman dijalankan lagi kapan saja, misalnya setelah update. Data tidak diubah.

## Langkah 6 — Buka dari HP / iPad / PC

Buka alamat dari Langkah 5 di browser perangkat yang tersambung ke Wi-Fi fasilitas.

1. Muncul **halaman login**. Login pertama: ID dan password sama, misalnya `momo` / `momo`, `nurse` / `nurse`, `care` / `care`.
2. **Segera ganti semua password awal** (lihat README, bagian Login).
3. Perangkat di tiap unit bisa langsung membuka alamat unitnya, misalnya `http://ALAMAT-IP-PI:3000/u/momo/`. Simpan sebagai ikon di layar utama. Setelah login, tombol 📱 menampilkan QR code alamat itu.

- **Atur IP tetap:** di pengaturan router, buat *DHCP reservation* untuk Pi, supaya alamatnya tidak berubah setelah router restart.
- Alamat `http://kaigo.local:3000` biasanya bisa di iPhone/iPad/Mac/Windows, tetapi tidak selalu di Android. Untuk Android pakai alamat IP.

---

## Pindah data dari PC Windows ke Pi

1. Di PC Windows: **tutup jendela hitam server**, lalu salin folder `C:\KaigoNikki\data` ke flashdisk. Kalau nama unit di `units.json` pernah diubah, salin juga `units.json`.
2. Colokkan flashdisk ke Pi, lalu pasang flashdisk (lihat di bawah), misalnya di `/mnt/usb`.
3. Di Pi:
   ```
   sudo systemctl stop kaigo-nikki
   mv ~/KaigoNikki/data ~/KaigoNikki/data-kosong
   cp -r /mnt/usb/data ~/KaigoNikki/data
   cd ~/KaigoNikki && sudo bash setup-linux.sh
   ```
   (Kalau ada `units.json` dari PC lama, salin juga: `cp /mnt/usb/units.json ~/KaigoNikki/`.)
   `setup-linux.sh` membetulkan pemilik file lalu menyalakan server lagi.
4. Kalau data dari versi lama masih berupa JSON (`db.json`, `accounts.json`), data itu dipindahkan otomatis ke SQLite saat server menyala. Password lama tetap berlaku.
5. Cek di browser bahwa catatan, pasien, dan halaman perawat sudah muncul, lalu hapus folder `data-kosong`.

> Data dari **versi lama satu unit per server** dipindahkan dengan `node tools/import-unit.js /mnt/usb/data-lama momo` (satu kali per unit, server dalam keadaan berhenti). Lihat README.

## Memasang flashdisk

```
lsblk -o NAME,SIZE,LABEL,MOUNTPOINT
```

Cari flashdisk dari ukurannya, misalnya `sdb1` berukuran 29G. **Jangan pilih SSD sistem** (biasanya `sda`, berukuran ratusan GB, dengan partisi yang terpasang di `/`). Lalu:

```
sudo mkdir -p /mnt/usb
sudo mount /dev/sdb1 /mnt/usb
```

Sebelum mencabut flashdisk: `sudo umount /mnt/usb`

## Backup

- **Otomatis:** setiap hari server membuat salinan setiap database (8 unit, perawat, login) di folder `backups` masing-masing (disimpan 30 hari). Salinan ini ada di SSD yang sama, jadi tetap perlu backup ke flashdisk.
- **Ke flashdisk** (disarankan seminggu sekali; aman dilakukan walaupun server sedang berjalan):
  ```
  sudo mount /dev/sdb1 /mnt/usb
  sudo bash ~/KaigoNikki/backup.sh /mnt/usb
  sudo umount /mnt/usb
  ```
  Hasilnya di flashdisk:
  - `kaigo-backup-TANGGAL-JAM/`: semua database, dengan susunan sama seperti folder `data` (`units/<id>/kaigo.db`, `nurse/kaigo.db`, `system.db`) ditambah `units.json`
  - `kaigo-uploads/`: foto dan video (setiap kali hanya file baru yang disalin)

**Memulihkan semuanya dari backup flashdisk:**
```
sudo systemctl stop kaigo-nikki
cd ~/KaigoNikki/data
find . -name '*.db-wal' -o -name '*.db-shm' | xargs -r rm -f
cp -r /mnt/usb/kaigo-backup-TANGGAL-JAM/. ~/KaigoNikki/data/
mv ~/KaigoNikki/data/units.json ~/KaigoNikki/units.json
cp -r /mnt/usb/kaigo-uploads/. ~/KaigoNikki/data/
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

Folder `data` tidak ikut tertimpa, karena ZIP tidak berisi folder `data`. `units.json` (daftar unit) dan `nurse.json` (jam reset 記入者 dan batas waktu halaman perawat) disimpan dulu lalu dikembalikan, supaya pengaturannya tidak kembali ke bawaan. Sebaiknya backup ke flashdisk dulu sebelum update.

## Terjemahan otomatis (opsional)

Di Raspberry Pi terjemahan **bisa** dipakai, tetapi pelan: ±20–40 detik per catatan (di PC ±5 detik). Catatan tetap langsung tersimpan dan tampil; terjemahannya menyusul. Butuh **Pi 4 RAM 8 GB** (minimal 4 GB) dan ±1 GB ruang SSD.

```
sudo apt install -y python3-venv
cd ~/KaigoNikki/translator
bash setup-translator.sh
sudo systemctl restart kaigo-nikki
```

(Jalankan `setup-translator.sh` **tanpa** `sudo`.) Butuh internet ±600 MB, sekali saja.

**Pi tanpa internet:** di Raspberry Pi lain yang punya internet, dengan Raspberry Pi OS 64-bit dan versi Python yang sama, jalankan `cd translator && bash make-offline-bundle.sh`. Salin folder `translator/wheels` dan `translator/model` yang dihasilkan ke Pi tujuan, lalu jalankan `bash setup-translator.sh` di sana.

**Mematikan terjemahan:** `sudo nano /etc/default/kaigo-nikki`, hapus tanda `#` di depan `KAIGO_TRANSLATE=off`, simpan (Ctrl+O, Enter, Ctrl+X), lalu `sudo systemctl restart kaigo-nikki`.

## Pengaturan

File `/etc/default/kaigo-nikki` berisi port, jumlah slot pasien, lokasi data, dan terjemahan. Setelah mengubahnya: `sudo systemctl restart kaigo-nikki`. Kalau port diubah, jalankan juga `sudo bash setup-linux.sh` lagi.

## Mematikan Pi dengan aman

```
sudo shutdown -h now
```

Tunggu sampai lampu hijau berhenti berkedip, baru cabut listrik. **Jangan langsung mencabut listrik** saat Pi menyala.

## Perintah berguna

| Perintah | Fungsi |
|---|---|
| `systemctl status kaigo-nikki` | Lihat apakah server berjalan |
| `sudo systemctl restart kaigo-nikki` | Jalankan ulang server |
| `sudo systemctl stop kaigo-nikki` | Hentikan server (misalnya sebelum memulihkan data) |
| `journalctl -u kaigo-nikki -f` | Lihat log server langsung (Ctrl+C untuk keluar) |
| `journalctl -u kaigo-nikki -n 100 --no-pager` | 100 baris log terakhir |
| `hostname -I` | Lihat alamat IP Pi |
| `vcgencmd measure_temp` | Suhu CPU (sebaiknya di bawah 70°C) |
| `df -h /` | Sisa ruang SSD |
| `node tools/reset-password.js care` | Kembalikan password akun `care` ke password awal (jalankan di folder aplikasi; server boleh tetap menyala) |
| `sudo bash setup-linux.sh --uninstall` | Hapus layanan otomatis (data tidak dihapus) |

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| Ikon menu (📅 👤 ⚙️ …) tidak muncul / berupa kotak di browser Pi atau Linux | Versi ini sudah membawa font emoji sendiri, jadi cukup **update aplikasi** lalu muat ulang halaman (Ctrl+Shift+R). Agar emoji di seluruh sistem juga tampil, pasang font: `sudo apt install -y fonts-noto-color-emoji fonts-noto-cjk`, lalu tutup dan buka lagi browsernya. |
| HP/iPad tidak bisa membuka alamat | Pastikan HP tersambung ke Wi-Fi fasilitas yang sama dan kabel LAN Pi terpasang. Cek alamat dengan `hostname -I`. Cek server dengan `systemctl status kaigo-nikki`. |
| `systemctl status` menunjukkan *failed* | Lihat penyebabnya: `journalctl -u kaigo-nikki -n 50 --no-pager`. Foto layar dan kirimkan. |
| "Port 3000 sudah dipakai" di log | Ada server lain yang memakai port itu, misalnya `./start.sh` yang dijalankan manual. Tutup yang manual; layanan otomatis sudah cukup. |
| "Versi Node.js terlalu lama" | Jalankan lagi `sudo bash setup-linux.sh`; Node.js baru akan dipasang. |
| Pi sering restart sendiri / ikon petir di layar | Adaptor listrik kurang kuat. Pakai adaptor resmi 5V 3A. |
| Aplikasi terasa lambat | Cek suhu (`vcgencmd measure_temp`). Kalau di atas 80°C, pakai casing dengan kipas. Kalau terjemahan aktif dan catatannya banyak, pertimbangkan mematikan terjemahan. |
| `Permission denied` saat menjalankan skrip | Jalankan dengan `bash`, misalnya `sudo bash setup-linux.sh` (file yang disalin dari Windows kadang kehilangan izin eksekusi). |
| `database rusak` di log | Server otomatis memulihkan database itu dari backup harian terbarunya. Cek datanya di browser. Kalau ada yang hilang, pulihkan dari backup flashdisk. |
| Lupa password (termasuk `care`) | Di Pi: `cd ~/KaigoNikki && node tools/reset-password.js care` → password kembali sama dengan ID. Jalankan **tanpa** `sudo`. |
| Server gagal jalan setelah menjalankan perintah dengan `sudo` (`permission denied` / `readonly database` di log) | Jalankan `cd ~/KaigoNikki && sudo bash setup-linux.sh` untuk membetulkan pemilik file. |
