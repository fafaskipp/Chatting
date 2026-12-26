# Cara memasang 介護日記 di komputer Windows

Komputer ini akan menjadi **server**: tempat semua data disimpan. Komputer lain, HP, dan iPad cukup membuka alamatnya di browser selama tersambung ke Wi-Fi/LAN yang sama.

Internet hanya dibutuhkan di **Langkah 1 dan 2** (download). Setelah itu aplikasi berjalan offline.

---

## Langkah 1 — Instal Node.js (sekali saja)

1. Buka https://nodejs.org/
2. Klik tombol download versi **LTS**.
3. Buka file `.msi` yang terdownload → klik **Next** terus sampai **Install** → **Finish**.
   - Biarkan semua pilihan bawaan. Tidak perlu mencentang "Tools for Native Modules".
4. Cek: tekan `Windows + R`, ketik `cmd`, Enter. Di jendela hitam ketik `node -v` lalu Enter. Kalau muncul angka **`v22.13.0` atau lebih baru** (misalnya `v22.x.x` atau `v24.x.x`), berarti berhasil. Versi lebih lama dari itu (misalnya `v18` atau `v20`) harus diganti dengan LTS terbaru, karena database SQLite ada di dalam Node.js versi baru. Tutup jendela itu.

## Langkah 2 — Download aplikasinya

1. Buka link ini di komputer tersebut:
   https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip
2. File ZIP akan terdownload ke folder **Downloads**.
3. Klik kanan file ZIP → **Extract All…** (展開) → **Extract**.
4. Di dalam hasil extract ada folder dengan nama panjang (`Chatting-kaigo-multi-unit`). Buka folder itu sampai terlihat file `start.bat`, `server.js`, folder `public`, dan lainnya.
5. **Pindahkan folder itu ke `C:\` dan ganti namanya menjadi `KaigoNikki`**, sehingga file `start.bat` berada di `C:\KaigoNikki\start.bat`.
   - Jangan biarkan di folder Downloads, supaya tidak terhapus tidak sengaja.

## Langkah 3 — Pengaturan awal (sekali saja)

1. Buka folder `C:\KaigoNikki`.
2. **Klik kanan** `setup-windows.bat` → **Run as administrator** (管理者として実行) → **Yes**.
   - Kalau muncul layar biru "Windows protected your PC": klik **More info** → **Run anyway**.
3. Script ini otomatis:
   - membuka port 3000 di Windows Firewall, supaya HP/iPad bisa masuk,
   - mematikan sleep saat komputer tersambung listrik (karena server menyala 24 jam),
   - membuat server **jalan otomatis** setiap Windows menyala,
   - membuat shortcut **Kaigo Nikki** di Desktop.
4. Di akhir akan tampil **alamat IP** komputer, misalnya `192.168.1.10`. **Catat alamat ini.**
5. Tekan tombol apa saja untuk menutup.

## Langkah 3b — Kunci komputer server dengan password Windows (wajib)

Siapa pun yang bisa memakai komputer server bisa mereset password care manager dengan `reset-password.bat`. Karena itu:

1. Settings → Accounts → Sign-in options → pasang **password Windows** untuk akun komputer ini.
2. Atur layar terkunci otomatis: Settings → Personalization → Lock screen → Screen saver → centang **On resume, display logon screen** (misalnya setelah 10 menit).
3. Password Windows hanya diketahui penanggung jawab resmi dan petugas cadangan. Jangan ditulis di kertas yang ditempel di dekat komputer.

Server tetap berjalan walaupun layar terkunci.

## Langkah 4 — Jalankan

1. Klik dua kali shortcut **Kaigo Nikki** di Desktop (atau `start.bat`).
2. Jendela hitam terbuka dan browser otomatis membuka `http://localhost:3000`.
3. **Jangan tutup jendela hitam itu.** Boleh di-minimize. Kalau ditutup, aplikasi berhenti.
4. Kalau muncul jendela Windows Firewall yang bertanya tentang Node.js: centang **Private networks** → **Allow access**.

## Langkah 5 — Buka dari HP / iPad / komputer lain

1. Sambungkan HP/iPad ke **Wi-Fi yang sama** dengan komputer server.
2. Buka Safari/Chrome, ketik: `http://ALAMAT-IP:3000` (halaman pilih unit), lalu tekan unit Anda
   Contoh: `http://192.168.1.10:3000`
3. Supaya mudah dibuka seperti aplikasi:
   - **iPad/iPhone (Safari):** tombol Share → **Add to Home Screen** (ホーム画面に追加).
   - **Android (Chrome):** menu ⋮ → **Add to Home screen**.

Alamat yang sama juga tertulis di jendela hitam server. Di halaman home aplikasi, tombol 📱 di sebelah judul menampilkan QR code alamat ini untuk dipindai dengan kamera HP.

### Langkah 5b — Buat ikon 「📒 介護日記」 untuk staf (sekali per perangkat)
Supaya staf langsung masuk ke unitnya, buat ikon yang mengarah ke alamat **unit masing-masing** (`/u/<id>/`, lihat `units.json`):
- **Komputer Windows (selain server):** klik kanan di Desktop → **New → Shortcut** → ketik alamat unit Anda, misalnya `http://192.168.1.10:3000/u/ume/` → **Next** → beri nama `介護日記` → **Finish**.
- **iPad / iPhone (Safari):** buka alamatnya → tombol Share → **Add to Home Screen** → nama `介護日記`.
- **Android (Chrome):** buka alamatnya → menu ⋮ → **Add to Home screen**.

## Langkah 6 — Mulai dipakai

1. Login pertama setiap akun memakai password awal (sama dengan ID-nya, misalnya `kaki`). Aplikasi langsung meminta membuat **password baru**, dan halaman lain tidak bisa dibuka sebelum password diganti.
2. Tab **⚙️ 管理** → daftarkan pasien dengan「＋ ここに登録する」.
3. Tekan **＋ 記録を書く** untuk menulis catatan pertama.
4. Pasangan unit shift malam diatur care manager di halaman care manager → **設定**.

---

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| HP/iPad tidak bisa membuka alamat | Pastikan Wi-Fi sama. Cek jendela hitam masih terbuka. Di Windows: Settings → Network & Internet → Wi-Fi → nama Wi-Fi → pilih **Private network**. Jalankan `setup-windows.bat` lagi sebagai administrator. |
| Alamat IP berubah setelah router restart | Buka jendela hitam server, alamat terbaru ditulis di sana (atau tab ⚙️ 管理). Agar tidak berubah lagi, minta orang yang mengurus router mengatur **IP tetap (DHCP reservation)** untuk komputer ini. |
| Muncul "Node.js belum terinstal" | Ulangi Langkah 1, lalu restart komputer. |
| Muncul "Versi Node.js di komputer ini terlalu lama" | Instal Node.js LTS terbaru (Langkah 1) — tidak perlu menghapus yang lama, installer akan menimpanya. Data tidak hilang. |
| Muncul "Port 3000 sudah dipakai" | Server sudah berjalan (misalnya otomatis saat Windows menyala). Cukup buka `http://localhost:3000`. |
| Muncul pesan error di jendela hitam | Pastikan `start.bat` berada di folder yang sama dengan `server.js` dan folder `public` (Langkah 2 no. 4–5). Kalau masih error, foto layar jendela hitam dan kirimkan. |

## Kalau lupa password

| Siapa yang lupa | Caranya |
|---|---|
| Akun unit atau perawat | Care manager membuka halaman care manager → tab **アカウント** → **パスワードをリセット** (tekan 2 kali). Password sementara 6 angka muncul di layar dan diberitahukan langsung ke orangnya. Saat login berikutnya, orang itu wajib membuat password baru. |
| Care manager | Di komputer server, klik dua kali **`C:\KaigoNikki\reset-password.bat`** → ketik `care` → Enter → ketik `y` → Enter. Password sementara 6 angka muncul di layar. Login dengan angka itu, lalu buat password baru. Server tidak perlu dimatikan. |

Langkah ini juga tertulis di lembar darurat (`docs\kinkyu-ja.pdf`) yang ditempel di dekat komputer server.

## Backup data

Semua data ada di folder **`C:\KaigoNikki\data`**, dalam bentuk database SQLite:
- `data\units\<unit>\kaigo.db`: catatan, pasien, dan agenda tiap unit, ditambah folder `uploads` untuk foto/video
- `data\nurse\kaigo.db`: halaman perawat
- `data\system.db`: akun login
- `data\archive\kaigo.db`: catatan penghuni yang sudah 退所 (dipegang care manager)
- `data\reports\reports.db`: laporan bulanan dan tahunan
- `data\feedback\feedback.db`: kotak saran

Untuk backup atau pindah komputer, **tutup jendela hitam server dulu**, lalu **salin seluruh folder `data`** ke flashdisk. Aplikasi juga membuat salinan harian otomatis (`kaigo-TANGGAL.db`) di folder `backups` masing-masing.

## Update ke versi baru

**Cara biasa: `update.bat` (sekali klik)**

1. Download ZIP terbaru: https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip (tidak perlu di-extract, biarkan di folder **Downloads**).
2. Kalau punya flashdisk, colokkan dulu.
3. Klik dua kali **`C:\KaigoNikki\update.bat`**. Atau tarik (drag) file ZIP ke atas `update.bat`.
4. Ikuti pertanyaan di jendela hitam. Biasanya cukup tekan **Enter** untuk pilihan bawaan.

Yang dikerjakan `update.bat`:
- mengecek bahwa ZIP itu benar Kaigo Nikki versi 8 unit,
- mematikan server (staf tidak bisa membuka aplikasi selama ±1–5 menit, jadi jalankan saat tidak ada yang sedang menulis),
- menyimpan **program dan data yang sekarang** ke `C:\KaigoNikki\_versions\<tanggal>` (untuk `rollback.bat`),
- kalau huruf flashdisk diisi (misalnya `E`): menyalin data ke `E:\kaigo-backup-<tanggal>`,
- memasang program baru **tanpa menyentuh** folder `data`, `units.json`, dan `nurse.json` (pengaturan fasilitas),
- menyalakan server lagi dan mengecek. **Kalau server versi baru tidak menyala dalam 60 detik, versi lama dikembalikan otomatis.**

Hanya 3 versi terakhir yang disimpan di `_versions`. Folder itu berisi salinan data (tanpa folder `backups` harian), jadi ukurannya kira-kira sebesar folder `data`.

> `update.bat` hanya ada mulai versi ini. Untuk pertama kali, pasang versi ini dengan cara manual di bawah. Update berikutnya sudah bisa memakai `update.bat`.

**Kalau setelah update ada yang aneh: `rollback.bat`**

1. Klik dua kali **`C:\KaigoNikki\rollback.bat`**.
2. Pilih nomor versi (Enter = versi tepat sebelum update terakhir).
3. Pertanyaan "Kembalikan data juga?": jawab **N** (bawaan). Program saja yang dikembalikan, catatan yang ditulis setelah update tetap ada. Jawab **Y** hanya kalau aplikasi masih error dengan data sekarang. Data sekarang tidak dihapus: dipindahkan ke `_versions\<tanggal>_sebelum-rollback`.
4. Kondisi sebelum rollback selalu disimpan dulu, jadi rollback juga bisa dibatalkan dengan menjalankan `rollback.bat` lagi dan memilih versi `…_sebelum-rollback`.

**Cara manual (tanpa `update.bat`)**

1. Tutup jendela hitam server.
2. Salin folder `C:\KaigoNikki\data`, `units.json`, dan `nurse.json` ke flashdisk.
3. Download ZIP terbaru (Langkah 2) dan extract.
4. Salin semua file baru ke `C:\KaigoNikki` dan timpa file lama, **kecuali folder `data`, `units.json`, dan `nurse.json`**. Kalau terlanjur tertimpa, salin kembali dua file itu dari flashdisk (kalau tidak, nama unit dan pengaturan halaman perawat kembali ke bawaan).
5. Jalankan lagi shortcut **Kaigo Nikki**.

> **Update dari versi lama (sebelum SQLite):** pastikan dulu Node.js versi 22.13 ke atas (Langkah 1), dan salin folder `data` ke flashdisk untuk berjaga-jaga. Saat server pertama kali jalan, semua `db.json`, `accounts.json`, dan `sessions.json` dipindahkan otomatis ke SQLite. File lama tidak dihapus, hanya diberi akhiran `.migrated-TANGGAL`. Di jendela hitam akan muncul tulisan "memindahkan data lama (JSON) ke database SQLite" untuk tiap unit.

## Berhenti memakai jalan-otomatis

Tekan `Windows + R`, ketik `shell:startup`, Enter, lalu hapus shortcut **Kaigo Nikki** di folder itu.
