# Memasang 介護日記 di Raspberry Pi

Panduan ini untuk memakai **Raspberry Pi 4** (atau Pi 5) sebagai server 介護日記 di satu unit. Setelah terpasang:
- Pi menyala → server jalan sendiri. Tidak perlu monitor, keyboard, atau jendela hitam.
- Kalau server berhenti karena error, server hidup lagi otomatis dalam 5 detik.
- Semua tetap **offline**: HP, iPad, dan PC staf membuka `http://ALAMAT-IP-PI:3000` lewat Wi-Fi unit.

Untuk PC Windows, lihat [SETUP-WINDOWS.md](SETUP-WINDOWS.md).

---

## Perangkat yang dibutuhkan (per unit)

| Barang | Keterangan |
|---|---|
| Raspberry Pi 4 | RAM **4 GB** cukup. RAM **8 GB** kalau ingin terjemahan otomatis. |
| **SSD + adaptor USB 3.0** (120–250 GB) | **Wajib disarankan.** Jangan menyimpan data di kartu microSD: kartu SD mudah rusak kalau sering ditulisi atau listrik mati mendadak. |
| Adaptor listrik resmi 5V 3A (USB-C) | Adaptor HP biasa sering kurang kuat, sehingga Pi bisa restart sendiri. |
| UPS kecil atau UPS HAT | Supaya Pi tidak mati mendadak saat listrik padam. |
| Kabel LAN | Sambungkan Pi ke router. **Jangan pakai Wi-Fi bawaan Pi** untuk server. |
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
   - **Hostname:** nama unit, huruf kecil tanpa spasi, misalnya `kaigo-momo`
   - **Username / password:** misalnya `kaigo` dan password yang kuat. **Catat dan simpan.**
   - Wi-Fi: **kosongkan** (Pi memakai kabel LAN)
   - **Locale:** Time zone `Asia/Tokyo`, keyboard `jp` (atau sesuai keyboard yang dipakai)
   - Tab **Services:** centang **Enable SSH** → *Use password authentication*
5. **Save** → **Yes** → tunggu sampai selesai, lalu cabut SSD.

> Pi 4 yang dibeli sejak 2021 bisa langsung menyala dari SSD USB. Kalau Pi tidak mau menyala dari SSD: di Imager pilih *Misc utility images → Bootloader (Pi 4 family) → USB Boot*, tulis ke kartu microSD, colokkan ke Pi, nyalakan, tunggu ±1 menit sampai lampu hijau berkedip terus, matikan, lalu cabut kartu SD.

## Langkah 2 — Pasang dan nyalakan Pi

1. Colokkan SSD ke port USB **biru** (USB 3.0) di Pi. Tidak perlu kartu microSD.
2. Sambungkan kabel LAN dari Pi ke router unit.
3. Colokkan listrik. Tunggu ±2 menit untuk penyalaan pertama.

## Langkah 3 — Masuk ke Pi dari PC

Di PC Windows yang tersambung ke jaringan yang sama: tekan `Windows + X` → **Terminal** (atau PowerShell), lalu ketik:

```
ssh kaigo@kaigo-momo.local
```

(ganti `kaigo` dan `kaigo-momo` dengan username dan hostname dari Langkah 1). Ketik `yes`, lalu masukkan password. Saat mengetik password, tulisannya memang tidak muncul.

> Kalau `kaigo-momo.local` tidak ditemukan: lihat alamat IP Pi di halaman pengaturan router (daftar perangkat), lalu `ssh kaigo@192.168.x.x`. Atau colokkan monitor dan keyboard langsung ke Pi.

Semua perintah di langkah berikutnya diketik di jendela ini.

## Langkah 4 — Ambil aplikasinya

### A. Kalau Pi tersambung ke internet (sementara)

```
cd ~
curl -L -o kaigo.zip https://github.com/fafaskipp/Chatting/archive/refs/heads/claude/kaigo-daily-notes-app-189iy9.zip
unzip -q kaigo.zip
mv Chatting-claude-kaigo-daily-notes-app-189iy9 KaigoNikki
rm kaigo.zip
```

(Kalau muncul `unzip: command not found`, jalankan `sudo apt install -y unzip` dulu.)

### B. Kalau Pi tidak punya internet sama sekali

Di PC yang punya internet:
1. Unduh ZIP aplikasi dari link di atas dan extract.
2. Unduh Node.js untuk Pi: buka https://nodejs.org/dist/latest-v24.x/ dan unduh file **`node-v24.…-linux-arm64.tar.xz`**. Taruh file itu **di dalam folder aplikasi** (sejajar dengan `server.js`).
3. Kirim folder aplikasi ke Pi dari Terminal/PowerShell di PC, misalnya:
   ```
   scp -r C:\KaigoNikki kaigo@kaigo-momo.local:~/KaigoNikki
   ```
   Atau salin lewat flashdisk (lihat "Memasang flashdisk" di bawah).

## Langkah 5 — Jalankan pemasangan (sekali saja)

```
cd ~/KaigoNikki
sudo bash setup-raspi.sh
```

Skrip ini:
1. Memasang **Node.js LTS**: mengunduh dari nodejs.org dan mengecek sidik jari filenya, atau memakai file `.tar.xz` yang sudah dibawa.
2. Membuat **layanan otomatis** `kaigo-nikki`: server jalan sendiri setiap Pi menyala dan hidup lagi kalau berhenti.
3. Membuka port di firewall, kalau ada firewall yang aktif.
4. Menampilkan alamat aplikasi, misalnya:
   ```
   http://192.168.1.20:3000
   http://kaigo-momo.local:3000
   ```

Skrip ini aman dijalankan lagi kapan saja, misalnya setelah update. Data tidak diubah.

## Langkah 6 — Buka dari HP / iPad / PC

Buka alamat dari Langkah 5 di browser perangkat yang tersambung ke Wi-Fi unit.

- **Atur IP tetap:** di pengaturan router, buat *DHCP reservation* untuk Pi, supaya alamatnya tidak berubah setelah router restart.
- Alamat `http://kaigo-momo.local:3000` biasanya bisa di iPhone/iPad/Mac/Windows, tetapi tidak selalu di Android. Untuk Android pakai alamat IP.
- Halaman pilih unit: `http://ALAMAT-IP-PI:3000/launcher`

---

## Pindah data dari PC Windows ke Pi

1. Di PC Windows: **tutup jendela hitam server**, lalu salin folder `C:\KaigoNikki\data` ke flashdisk.
2. Colokkan flashdisk ke Pi, lalu pasang flashdisk (lihat di bawah), misalnya di `/mnt/usb`.
3. Di Pi:
   ```
   sudo systemctl stop kaigo-nikki
   mv ~/KaigoNikki/data ~/KaigoNikki/data-kosong
   cp -r /mnt/usb/data ~/KaigoNikki/data
   cd ~/KaigoNikki && sudo bash setup-raspi.sh
   ```
   `setup-raspi.sh` membetulkan pemilik file lalu menyalakan server lagi.
4. Kalau data dari versi lama masih berupa `db.json`, data itu dipindahkan otomatis ke SQLite (`kaigo.db`) saat server menyala.
5. Cek di browser bahwa catatan dan pasien sudah muncul, lalu hapus folder `data-kosong`.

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

- **Otomatis:** setiap hari server membuat salinan database di `~/KaigoNikki/data/backups/kaigo-TANGGAL.db` (disimpan 30 hari). Salinan ini ada di SSD yang sama, jadi tetap perlu backup ke flashdisk.
- **Ke flashdisk** (disarankan seminggu sekali; aman dilakukan walaupun server sedang berjalan):
  ```
  sudo mount /dev/sdb1 /mnt/usb
  sudo bash ~/KaigoNikki/backup.sh /mnt/usb
  sudo umount /mnt/usb
  ```
  Hasilnya: folder `kaigo-backup-TANGGAL-JAM` (database) dan `kaigo-uploads` (foto/video) di flashdisk.

**Memulihkan dari backup:**
```
sudo systemctl stop kaigo-nikki
cp /mnt/usb/kaigo-backup-TANGGAL-JAM/kaigo.db ~/KaigoNikki/data/kaigo.db
rm -f ~/KaigoNikki/data/kaigo.db-wal ~/KaigoNikki/data/kaigo.db-shm
cp -r /mnt/usb/kaigo-uploads/. ~/KaigoNikki/data/uploads/
cd ~/KaigoNikki && sudo bash setup-raspi.sh
```

## Update ke versi baru

```
sudo systemctl stop kaigo-nikki
cd ~
curl -L -o kaigo.zip https://github.com/fafaskipp/Chatting/archive/refs/heads/claude/kaigo-daily-notes-app-189iy9.zip
unzip -q kaigo.zip
cp -r Chatting-claude-kaigo-daily-notes-app-189iy9/. KaigoNikki/
rm -rf kaigo.zip Chatting-claude-kaigo-daily-notes-app-189iy9
cd ~/KaigoNikki && sudo bash setup-raspi.sh
```

Folder `data` tidak ikut tertimpa, karena ZIP tidak berisi folder `data`. Sebaiknya backup ke flashdisk dulu sebelum update.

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

File `/etc/default/kaigo-nikki` berisi port, jumlah slot pasien, lokasi data, dan terjemahan. Setelah mengubahnya: `sudo systemctl restart kaigo-nikki`. Kalau port diubah, jalankan juga `sudo bash setup-raspi.sh` lagi.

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
| `sudo bash setup-raspi.sh --uninstall` | Hapus layanan otomatis (data tidak dihapus) |

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| HP/iPad tidak bisa membuka alamat | Pastikan HP tersambung ke Wi-Fi unit yang sama dan kabel LAN Pi terpasang. Cek alamat dengan `hostname -I`. Cek server dengan `systemctl status kaigo-nikki`. |
| `systemctl status` menunjukkan *failed* | Lihat penyebabnya: `journalctl -u kaigo-nikki -n 50 --no-pager`. Foto layar dan kirimkan. |
| "Port 3000 sudah dipakai" di log | Ada server lain yang memakai port itu, misalnya `./start.sh` yang dijalankan manual. Tutup yang manual; layanan otomatis sudah cukup. |
| "Versi Node.js terlalu lama" | Jalankan lagi `sudo bash setup-raspi.sh`; Node.js baru akan dipasang. |
| Pi sering restart sendiri / ikon petir di layar | Adaptor listrik kurang kuat. Pakai adaptor resmi 5V 3A. |
| Aplikasi terasa lambat | Cek suhu (`vcgencmd measure_temp`). Kalau di atas 80°C, pakai casing dengan kipas. Kalau terjemahan aktif dan catatannya banyak, pertimbangkan mematikan terjemahan. |
| `Permission denied` saat menjalankan skrip | Jalankan dengan `bash`, misalnya `sudo bash setup-raspi.sh` (file yang disalin dari Windows kadang kehilangan izin eksekusi). |
| `kaigo.db rusak` di log | Server otomatis memulihkan dari backup harian terbaru. Cek datanya di browser. Kalau ada yang hilang, pulihkan dari backup flashdisk. |
