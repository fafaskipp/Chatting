# 📒 介護日記 8ユニット版 (Kaigo Nikki Multi-Unit)

Aplikasi web catatan harian untuk pekerjaan kaigo. Berjalan **offline** di satu komputer (server) dan bisa dibuka dari komputer/tablet/HP lain di jaringan Wi-Fi/LAN yang sama.

> **Proyek ini terpisah dari versi lama "1 server = 1 unit".** Di sini **1 server melayani 8 unit sekaligus**, dan catatan tiap unit disimpan **terpisah** (pasien, catatan, agenda, foto, tempat sampah, dan backup masing-masing). Satu unit tidak bisa melihat atau mengubah data unit lain, kecuali dengan membuka halaman unit itu.

## ⬇️ Download & 🔄 update

**Versi yang dipakai di fasilitas** ada di branch `kaigo-multi-unit`:
https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip

> Jangan memakai tombol "Code → Download ZIP" di halaman depan GitHub: branch yang terbuka di sana adalah versi lama.

| Komputer server | Pasang pertama kali | Update |
|---|---|---|
| Windows | [SETUP-WINDOWS.md](SETUP-WINDOWS.md) Langkah 1–4 (bahasa Jepang: [SETUP-WINDOWS-ja.md](SETUP-WINDOWS-ja.md); versi cetak: `docs/setup-windows-ja.pdf` dan `docs/setup-windows-id.pdf`, dibuat dengan `python3 tools/manual/setup_pdf.py`) | download ZIP, lalu klik dua kali **`update.bat`**. Kalau ada masalah: **`rollback.bat`** ([penjelasan](SETUP-WINDOWS.md#update-ke-versi-baru)) |
| Linux | [SETUP-LINUX.md](SETUP-LINUX.md) Langkah 1–3 | [perintah update](SETUP-LINUX.md#update-ke-versi-baru) |
| Raspberry Pi | [SETUP-RASPBERRY-PI.md](SETUP-RASPBERRY-PI.md) Langkah 1–5 | [perintah update](SETUP-RASPBERRY-PI.md#update-ke-versi-baru) |

Yang **tidak boleh tertimpa** saat update: folder `data/` (semua catatan dan foto), `units.json`, dan `nurse.json`. `update.bat` dan perintah di atas sudah menjaganya. Backup ke flashdisk dulu sebelum update. Setelah update, tekan Ctrl+Shift+R di browser kalau tampilannya masih lama.

**Mencoba branch lain tanpa menyentuh server asli** (contoh: tampilan baru `redesign-care-nurse`), di folder baru, dengan data dummy dan port 3001:
```bash
git clone -b redesign-care-nurse https://github.com/fafaskipp/Chatting.git kaigo-coba
cd kaigo-coba
node tools/seed-year-demo.js
KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3001 node server.js
```
Mengambil perubahan terbaru di folder itu: hentikan server (Ctrl+C), `git pull`, lalu jalankan lagi baris terakhir. Tanpa git: ganti nama branch di link ZIP di atas.

## Login (10 akun)
Membuka aplikasi selalu ke **halaman login**: pilih tombol akun, lalu ketik password.

| Akun | ID | Password awal | Setelah login |
|---|---|---|---|
| 8 unit | `momo` `ume` `kaki` `biwa` `nashi` `yuzu` `mikan` `ringo` | sama dengan ID | langsung ke catatan unitnya |
| Nurse (看護師) | `nurse` | `nurse` | halaman semua unit + 🩺 看護師ページ |
| Care manager (ケアマネジャー, admin) | `care` | `care` | halaman semua unit |

**Password awal wajib diganti.** Saat login pertama dengan password awal (atau setelah care manager mereset password), akun langsung dibawa ke halaman ganti password dan tidak bisa membuka halaman atau data lain sampai password diganti (diperiksa server). Password baru minimal 4 karakter dan tidak boleh sama dengan ID login. Server demo (`KAIGO_DEMO=1`) melewati aturan ini supaya data dummy bisa diisi.

Hak akses (diperiksa di **server**, bukan hanya disembunyikan di layar):

| | Unit sendiri | Unit lain |
|---|---|---|
| Akun unit | semua: tulis, edit, hapus, pasien, agenda, pengaturan, tempat sampah | **hanya unit pasangan shift malam** (diatur care manager): melihat tab 📅 日付・👤 利用者・🗓 予定 dan menambah catatan. Nama penulis otomatis nama unitnya (mis. かきの木); **bisa mengedit catatan yang ditulisnya sendiri**, tidak bisa menghapus. **Unit lain sama sekali tidak bisa dibuka** (halaman, API, dan foto ditolak server; di home tampil 🔒) |
| Nurse / Care manager | — | melihat semua unit (termasuk 評価・まとめ), **menulis** catatan & agenda, **mengedit hanya tulisannya sendiri**, **tidak bisa menghapus apa pun** |

- **🌙 Pasangan shift malam:** ditentukan care manager di **⚙️ 設定 → 夜勤のペア** (satu unit maksimal satu pasangan, dua arah). Akun unit tidak bisa mengubahnya sendiri; pilihan "unit sebelah" di ⚙️ 管理 unit hanya menampilkan pasangan itu. Pasangan bawaan (dibuat sekali saat versi ini pertama kali jalan): モモの木↔うめの木, かきの木↔びわの木, なしの木↔ゆずの木, みかん↔りんご. Setiap perubahan tercatat.
- **Catatan yang dihapus tidak pernah hilang:** hapus → tempat sampah unit (30 hari, bisa dikembalikan). Setelah 30 hari, atau kalau unit menekan 「ゴミ箱から消す」, catatan hilang dari layar unit tetapi **tetap tersimpan** (seperti coretan dua garis di catatan kertas). Care manager bisa melihat semuanya di tab **🗑 削除記録** (siapa dan kapan menghapus, hanya baca). Berlaku untuk catatan dan agenda.
- **✏️ Riwayat edit:** setiap kali catatan diedit, isi sebelumnya (teks, jenis, penghuni, penulis, tanggal, foto) disimpan bersama siapa dan kapan mengedit. Catatan yang pernah diedit menampilkan tombol 「✏️ 修正 N回」 untuk melihat riwayatnya. Foto yang dilepas saat edit tidak dihapus dari server.
- Menghapus (catatan, agenda, pasien, tempat sampah), data pasien, dan pengaturan unit hanya milik **akun unit itu** — unit adalah pihak terkuat atas catatannya. Catatan yang ditulis nurse/care manager diberi tanda 🩺/📋 dan bisa dihapus oleh unit.
- Akun unit membuka unit pasangannya lewat tombol 🏠 (semua unit) atau tombol unit sebelah di paling bawah 📅 日付. Saat melihat unit lain muncul pita biru "見るだけ" dan tombol tulis/edit/hapus hilang.
- **Ganti password sendiri:** akun unit di tab ⚙️ 管理 (kartu 🔑); nurse & care manager lewat tombol 🔑 アカウントの設定 di home.
- **Care manager** di halaman itu juga bisa mengganti nama dan mereset password ke-10 akun. Mereset password mengeluarkan akun itu dari semua perangkat.
- **Pop-up 🔔 ほかの人からの新しい記録:** saat membuka unitnya sendiri, staf unit melihat catatan baru yang ditulis nurse, care manager, atau unit lain di unit itu. 「✅ 確認しました」 menghilangkan pop-up untuk semua perangkat unit itu; 「あとで」 menundanya.
- Home nurse/care manager menampilkan **🔔 この1週間の大事なこと**: catatan ⭐ penting dan ⚠️ ヒヤリ・事故 dari semua unit selama **7 hari terakhir**, dikelompokkan per hari (hari ini paling atas, lalu kemarin, dst.), terbaru di atas dalam tiap hari, lengkap dengan nama penghuni dan penulis. Bisa disaring per unit. Hari tanpa catatan tetap ditampilkan agar terlihat urutannya.
- Masa login: akun unit 30 hari per perangkat; nurse/care manager 12 jam. 5 kali salah password → tunggu 1 menit.
- **Halaman perawat dan care manager** punya tombol **ログアウト** di kanan atas (sebelah ホーム). Setiap kali halaman perawat dibuka (termasuk kembali dari home), muncul jendela untuk memilih **記入者** (nama perawat). Kalau nama sebelumnya masih tersimpan, cukup tekan「はい、◯◯ です」; jendela ini tidak bisa ditutup tanpa memilih nama.
- **Lupa password (unit / perawat):** care manager membuka tab **アカウント** di halaman care manager, menekan **パスワードをリセット** 2 kali, lalu memberi tahu password sementara 6 angka yang muncul. Akun itu keluar dari semua perangkat dan wajib membuat password baru saat login berikutnya. Nama akun juga bisa diubah di tab itu.
- **Lupa password (care manager sendiri):** di komputer server klik dua kali **`reset-password.bat`** → ketik ID `care` → `y`. Password sementara 6 angka muncul di layar. Server boleh tetap menyala. (Perintah langsung: `node tools/reset-password.js` untuk daftar akun, `node tools/reset-password.js care` untuk password sementara, `node tools/reset-password.js care passwordbaru`.) Karena siapa pun yang bisa memakai komputer server bisa mereset password, **komputer server harus dikunci dengan password Windows**. Langkah ini juga ada di lembar darurat `docs/kinkyu-ja.pdf`.
- Akun dan sesi login disimpan di database SQLite `data/system.db` (password dalam bentuk hash scrypt). `tools/reset-password.js` boleh dijalankan saat server menyala.
- Catatan keamanan: login berjalan lewat HTTP di jaringan lokal, jadi password tidak terenkripsi di kabel/Wi-Fi kantor. Jangan buka server ini ke internet.

## 📱 QR code untuk membuka di perangkat lain
**Hanya setelah login:** tekan **📒 介護日記 📱** di home, atau **nama unit** di bar biru halaman unit. Halaman login tidak menampilkan QR, dan alamat server juga tidak diberikan sebelum login. Pop-up QR code muncul dan bisa dipindai kamera HP/tablet.
- Kalau aplikasi dibuka di komputer server (`localhost`), QR otomatis memakai **alamat jaringan** (mis. `http://192.168.1.10:3000`), bukan localhost. Kalau ada lebih dari satu jaringan, alamat bisa dipilih.
- QR dari halaman unit langsung membuka unit itu (`/u/kaki/`); perangkat baru akan diminta login dulu.
- Dibuat offline dengan `public/vendor/qrcode.js` (qrcode-generator, MIT). Ada tombol 📋 untuk menyalin alamat.
- HP harus tersambung ke Wi-Fi yang sama.

## Cara kerja 8 unit
- Buka `http://ALAMAT-IP:3000` → muncul **halaman pilih unit** (8 tombol buah: モモの木・うめの木・かきの木・びわの木・なしの木・ゆずの木・みかん・りんご) dengan jumlah catatan hari ini.
- Tekan satu unit → masuk ke `http://ALAMAT-IP:3000/u/ume/` (alamat tiap unit tetap, boleh dibuat shortcut / ikon layar utama di HP & iPad unit itu).
- Tombol 🏠 di kiri atas kembali ke pilihan unit.
- **Shift malam (1 petugas, 2 unit):** di ⚙️ 管理 pilih **unit sebelah** dari daftar → tombol 「…の記録を見る ▶」 muncul di paling bawah layar 📅 日付. Tidak perlu lagi mengetik alamat.
- Bahasa (日本語 / Indonesia / English) dipilih sekali per perangkat dan berlaku untuk semua unit.
- Daftar dan nama unit ada di **`units.json`** (id = huruf kecil/angka untuk alamat; name = nama tampil; color & shape = gambar buah). Mengganti nama di ⚙️ 管理 juga mengubah nama di halaman pilih unit. Untuk menambah/mengurangi unit, ubah `units.json` lalu restart server.
- Data: `data/units/<id>/` (`kaigo.db` SQLite, `uploads/`, `backups/`). Backup harian otomatis 30 hari per unit.
- Satu penerjemah offline dipakai bersama oleh semua unit.
- **Memindahkan data dari versi lama** (tiap unit sebelumnya punya server sendiri; `db.json` maupun `kaigo.db` SQLite): hentikan server baru, lalu `node tools/import-unit.js D:\kaigo-lama\data ume` (folder `data` lama → id unit). Ulangi untuk tiap unit. Folder lama tidak diubah.


## Fitur
- **📅 日付** — catatan per tanggal, yang terbaru paling atas. Tombol cepat 今日 / 昨日 / 1週間 / 1か月 / すべて dan ⭐ 重要だけ. Pilih tanggal, jenis, dan cari kata ada di「🔍 詳しく探す」.
- Daftar catatan tampil 50 per halaman, lanjutkan dengan「⬇ もっと見る」.
- **👤 利用者** — tekan tombol nama (atau ketik nama/ふりがな) → hanya catatan pasien itu yang tampil, plus memo pasien. Catatan ditampilkan per bulan; pindah bulan dengan ◀ 前の月 / 次の月 ▶.
- **⚙️ 管理** — slot pasien (枠). Nama unit tidak lagi diubah dari layar: nama diambil dari `units.json` (kalau dulu pernah diubah lewat layar ⚙️ 管理, nama itu tetap dipakai). Pasangan shift malam (となりのユニット) diatur care manager di ⚙️ 設定. Tombol ✏️ 編集 untuk mengubah data, 🚪 退所 saat pasien keluar/meninggal: slot menjadi （空き） dan bisa langsung diisi pasien pengganti dengan「＋ ここに登録する」. Catatan pasien lama tidak tercampur dengan pasien baru.
- **🌐 Bahasa** — tombol 🌐 di pojok kanan atas: 日本語 (default) / Bahasa Indonesia / English. Pilihan disimpan per perangkat (localStorage), tanpa internet. Karena penyimpanan browser per alamat, setiap alamat unit perlu dipilih sekali di tiap perangkat; tombol unit sebelah membawa pilihan bahasa otomatis (`?lang=`). Kategori disimpan dalam bahasa Jepang di data, jadi hitungan dan deteksi insiden tetap sama di semua bahasa. Kamus ada di `public/lang/{ja,id,en}.js`; cek kelengkapan setelah mengedit dengan `node tools/check-lang.js`. Terjemahan Indonesia/Inggris sebaiknya dikoreksi penutur asli. Bahasa tidak lagi dipilih otomatis dari bahasa browser; default selalu Jepang sampai dipilih. Panduan/manual PDF dan halaman launcher masih bahasa Jepang.
- **🤖 Terjemahan otomatis offline (opsional)** — staf menulis catatan/agenda dalam **bahasa Jepang**; server menerjemahkannya di latar belakang ke Indonesia dan Inggris dengan model NLLB-200 distilled 600M (int8) lewat CTranslate2. Semuanya jalan di PC unit **tanpa internet** dan tanpa data keluar. Sudah diuji dengan model asli: sekitar 5 detik untuk beberapa kalimat di CPU biasa, memakai RAM sekitar 1–2 GB.
  - Catatan asli selalu tampil; terjemahan tampil di atasnya dengan label 🤖 saat bahasa aplikasi bukan Jepang. Hasil disimpan di database (kolom `tr`), tidak diterjemahkan ulang; kalau teks diedit, dibuat ulang. Catatan 60 hari terakhir yang sudah ada diterjemahkan otomatis saat pertama aktif.
  - **Kamus istilah perawatan** `translator/glossary.json` (≈80 istilah: 褥瘡, 失禁, 排便, 誤嚥, ヒヤリハット, 転倒, 傾眠 …). Model mentah sering salah besar untuk istilah ini (misalnya 褥瘡 → "I don't have a shell", 徘徊 → "frog"), jadi istilah dilindungi dan diganti terjemahan baku. Bisa ditambah/diubah dengan editor teks (format: `"言葉": {"en": "...", "id": "..."}`); berlaku tanpa restart.
  - **Pasang sekali (butuh internet ±600 MB hanya untuk ini):** instal Python 3.10+ (centang "Add python.exe to PATH"), klik dua kali `translator\setup-translator.bat`, lalu jalankan `start.bat` seperti biasa — server menjalankan penerjemah sendiri. Unduhan bisa dilanjutkan kalau terputus. Tanpa pemasangan, aplikasi tetap normal (hanya Jepang). Status terlihat di tab ⚙️ 管理.
  - **PC tanpa internet sama sekali:** di PC yang punya internet, instal Python lalu klik dua kali `translator\make-offline-bundle.bat` (mengunduh folder `wheels` + `model`). Zip seluruh proyek **tanpa** folder `venv` dan `data`, lalu bawa zip + installer Node.js + installer Python (versi **sama** dengan PC pertama, mis. 3.12) ke PC tujuan. Di sana instal keduanya, unzip, dan klik `translator\setup-translator.bat` — tanpa internet pun jalan. Folder `venv` jangan dibawa (tidak bisa dipindah antar komputer).
  - Env: `KAIGO_TRANSLATE=off` mematikan, `TRANSLATOR_PORT`, `TRANSLATOR_URL`, `KAIGO_PYTHON`.
  - **Batas kualitas:** ini terjemahan mesin untuk membantu memahami isi, bukan pengganti konfirmasi. Bahasa Jepang sering menghilangkan subjek, sehingga hasil bisa berbunyi "I ate…" / "Aku makan…" padahal maksudnya penghuni; tata bahasa kadang janggal. Nama orang/obat di luar kamus bisa salah. Untuk kejadian penting (jatuh, salah obat, demam) tetap konfirmasi langsung.
- **🗓 予定** — kalender bulanan seperti Google Calendar, diisi langsung di aplikasi: tanggal, jam, isi agenda, pasien (atau 全体), ulangi (なし / 毎週 / 毎月, bisa sampai tanggal tertentu), dan memo. Ketuk tanggal untuk melihat atau menambah agenda hari itu. Agenda hari ini dan besok muncul sebagai pengingat 🔔 di atas tab 📅 日付, dan jumlah agenda hari ini tampil di tab 🗓.
- **📝 評価** — hanya menampilkan data (tanpa input): per bulan, setiap pasien beserta kejadian bulan itu — ⚠️ ヒヤリ・事故 dan ⭐ catatan penting — diambil otomatis dari catatan harian. Tombol「📖 この月の記録をすべて見る」untuk melihat semua catatan pasien bulan itu. Pindah bulan dengan ◀ 前の月 / 次の月 ▶. Bisa dicetak.
- **📊 まとめ** — rekap per bulan (semua pasien atau satu pasien): jumlah catatan, ヒヤリ・事故, catatan penting, jumlah per jenis dan per pasien, serta daftar catatan ⭐ 重要. Bisa dicetak.
- **🗑 ゴミ箱** — catatan, agenda, atau pasien yang dihapus masuk ke sini. Saat pasien dihapus, **semua data yang berhubungan dengan pasien itu** (catatan dan agenda, termasuk yang sebelumnya sudah dihapus satu per satu) dikumpulkan jadi satu bersama pasien; saat pasien dihapus permanen, semuanya ikut terhapus. Bisa dilihat (📖 記録を見る), dikembalikan (↩️ 元に戻す), atau dihapus permanen (完全に消す). Isi ゴミ箱 **terhapus otomatis setelah 30 hari**.
- **⚠️ ヒヤリハット dan 🚨 事故 dipisah:** jenis catatan 「ヒヤリハット」 (hampir terjadi) dan 「事故」 (benar-benar terjadi) dihitung terpisah di 評価, まとめ, home 「この1週間の大事なこと」, dan laporan bulanan/tahunan. Catatan lama berjenis 「ヒヤリ・事故」 dipilah otomatis dari teksnya: kalau berisi kata seperti ヒヤリ・しそう・そうになった・未然 dihitung ヒヤリハット, selain itu 事故. Di layar tampil sebagai 「ヒヤリ・事故（前の版）」, dan bisa dipastikan dengan mengedit jenisnya. Tombol jenis lama tidak muncul lagi. Laporan yang dibuat sebelum perubahan ini tetap menampilkan satu kolom 「ヒヤリ・事故」.
- Catatan berisi teks, **foto** (otomatis diperkecil agar ringan) dan video pendek (maks. 100MB), jenis catatan **bebas** (ketik sendiri atau pilih tombol: 食事・服薬・ヒヤリ・事故 dll.), penulis, tanda ⭐ 重要.
- **🖨 印刷・PDF** — mencetak daftar yang sedang tampil (pilih「PDFに保存」di jendela cetak untuk membuat PDF).
- Otomatis menampilkan catatan baru dari komputer lain (setiap 10 detik). Beberapa orang bisa menyimpan catatan bersamaan tanpa ada yang hilang.
- Menu tab memakai nama pendek dengan ikon, sama di semua ukuran layar. Di HP, menu pindah ke bawah layar agar mudah dijangkau jempol.

## 📅 Jadwal + catatan hari ini
Saat menambah jadwal baru (予定を入れる), kotak **「📝 今日の記録にも残す（申し送り用）」** sudah tercentang. Kalau disimpan, di catatan **hari ini** otomatis muncul: 「📅 予定を入れました：1/15（金） 10:00 内科受診」 + memo jadwalnya, untuk penghuni yang sama, dengan nama 記入者. Kategori otomatis 「受診」 kalau judulnya berisi kata seperti 受診・病院・通院・歯科, selain itu 「その他」. Hilangkan centangnya kalau tidak perlu. Saat mengedit jadwal yang sudah ada, kotak ini tidak muncul.

## 📥 Menambahkan data lama (versi JSON) ke versi sekarang (SQLite)
Versi lama menyimpan catatan di `db.json`. Versi sekarang memakai SQLite (`kaigo.db`). Catatan lama bisa **ditambahkan** ke satu unit tanpa menghapus data sekarang.

**Windows**: tutup jendela server, klik dua kali **`import-data.bat`**, isi folder data lama (contoh `E:\data`) dan ID unit, cek ringkasannya, ketik `y`, lalu jalankan `start.bat` lagi. Atau lewat Command Prompt di folder aplikasi:
```
node tools\import-json.js --from E:\data --unit momo
```
**Raspberry Pi**:
```
sudo systemctl stop kaigo-nikki
node tools/import-json.js --from /media/$USER/USB/data --unit momo
sudo systemctl start kaigo-nikki
```
- `--from` boleh berupa folder `data` versi 1 unit (berisi `db.json` dan `uploads/`), folder `data/units/<ID>` versi 8 unit lama, atau file `db.json`. `--unit` adalah ID dari `units.json`.
- **Penghuni dicocokkan dengan nama**: spasi, 「様」, dan huruf lebar/sempit tidak dipedulikan. Kalau namanya sama, catatan lama masuk ke orang itu. Kalau tidak ada, orang itu dimasukkan ke slot kosong (slot lamanya kalau masih kosong). Kalau ada 2 orang bernama sama di unit sekarang, atau slot penuh, tool berhenti tanpa mengubah apa pun.
- Sebelum menulis, tool menampilkan ringkasan (siapa digabung, siapa baru, jumlah catatan/jadwal/foto) dan menunggu `y`. Lalu `kaigo.db` yang sekarang dicadangkan ke `backups/kaigo-before-import-<tanggal>.db`.
- Catatan yang sudah pernah dimasukkan tidak masuk dua kali, jadi aman dijalankan ulang. Isi tempat sampah versi lama tidak ikut. File di flashdisk tidak diubah.
- Server harus mati saat tool dijalankan. Akun login lama tidak ikut dipindah, jadi akun dan password sekarang tetap dipakai.

## 🩺 Halaman perawat (`/nurse.html`)
Hanya untuk akun **nurse** (care manager dan akun unit diarahkan ke halamannya sendiri; API menolak dengan 403). Dibuka dari tombol biru **🩺 看護師ページ** di home nurse. Tulisan di layar hanya bahasa Jepang, huruf besar, tombol minimal 44px. Data perawat **hanya** ada di `data/nurse/` dan tidak terlihat oleh unit. Ini catatan internal/pengingat perawat — catatan resmi BAB dan obat tidak disimpan di sini.

- **Header**: judul sesuai tab + kolom **記入者**. Nama diketik sekali, dipakai untuk semua input, disimpan di perangkat, dan otomatis dikosongkan pada jam di `nurse.json` (awal: 07:00 dan 20:00). Kalau kosong muncul tanda merah **未入力** dan penyimpanan ditolak.
- **✅ チェックリスト**: filter 分類 (すべて + semua kategori) dengan jumlah tugas yang belum selesai (bulatan merah) atau ✓ hijau. Satu kartu per penghuni dengan tombol「＋ 作業を追加」. Tiap tugas: lingkaran selesai (1 kali tekan → 「実施済 HH:MM・nama」; **membatalkan harus tekan 2 kali**), kategori, waktu, isi, status, ✏️. Status selesai kembali kosong setiap hari, tugas tetap ada sampai diakhiri. Tugas yang lewat batas waktu dan belum selesai → kartu berbingkai merah. Tugas 処置 punya deretan foto (3 terakhir + tanggal) dan tombol 📷 untuk menambah foto kapan saja. Tombol ＋ melayang di kanan bawah.
- **Form tugas** (dari bawah): unit (8 tombol) → penghuni → 分類 (処置・薬・排便・その他, bisa「＋ 分類を追加」; nama yang mirip ditampilkan supaya tidak dobel, dipakai bersama semua perangkat) → isi + 📷 → waktu (朝/昼/夕/時間指定/就寝前) → pengulangan (毎日（終了まで）/今日のみ/3日間/1週間). Perawatan di hari tertentu saja dibuat dengan 今日のみ pada hari itu. Obat 3 kali sehari = 3 tugas. Saat edit ada「作業を終了して履歴へ移す」: **治癒で終了 / 中止で終了** (tekan 2 kali). Tugas yang periodenya habis otomatis pindah ke 履歴 dengan alasan **期間終了**. Tugas tidak pernah dihapus.
- **📝 メモ**: filter unit (geser ke samping) dengan jumlah memo. Satu kartu per penghuni: memo terbaru (最新) + jumlah, 「もっと見る（N件）」/「閉じる」. Jenis memo: 転倒・皮膚・体調・お風呂・その他 + bisa ditambah. Memo **bisa diedit, tidak bisa dihapus**.
- **📜 履歴**: hanya dilihat. Satu kotak per masa perawatan: tanggal mulai 〜 selesai, alasan (治癒 hijau, 中止/期間終了 abu-abu), kategori, isi, semua foto, 終了者.
- **Batas waktu**: 朝 10:00, 昼 13:00, 夕 18:00, 就寝前 21:00, jam tertentu memakai jamnya sendiri. Diubah di `nurse.json` (lalu restart server).
- **Audit**: setiap tambah, edit, akhiri, batalkan selesai, tambah foto, tambah kategori, dan edit memo dicatat di tabel `audit_log` (siapa, kapan, isi sebelum/sesudah).
- **Data**: `data/nurse/kaigo.db` (SQLite) — tabel `tasks`, `memos`, `categories`, `task_done` (catatan selesai harian, hanya ditambah; pembatalan diberi tanda `undone_at`), `audit_log`. Tanggal disimpan `YYYY-MM-DD HH:mm` (jam fasilitas), di layar tampil MM/DD (tahun hanya kalau berbeda). Foto di `data/nurse/uploads/` (dikompres di HP sebelum dikirim). Sebelum bentuk tabel berubah, database otomatis di-backup ke `backups/kaigo-before-v<versi>-<tanggal>.db`.
- **Versi lama halaman perawat** (hitungan BAB, aturan sembelit, dll.) sudah diganti. Saat server versi ini pertama kali jalan, data lamanya dipindahkan ke `data/nurse/archive-old-page-<tanggal>/` (tidak dipakai lagi; boleh dihapus manual kalau sudah yakin).
- **Data demo (terpisah dari data asli)**: jalankan server demo di folder dan port lain, lalu isi:
  ```
  KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3001 node server.js        (Windows: set KAIGO_DEMO=1&& set DATA_DIR=data-demo&& set PORT=3001&& node server.js)
  node tools/seed-demo.js --url http://localhost:3001
  node tools/seed-nurse-demo.js --url http://localhost:3001
  ```
  Teks demo diawali 【デモ】. Tool ini menolak port 3000 (server asli) kecuali dengan `--force`.

## 🎨 Tampilan perawat & care manager

- Hanya `/nurse.html` dan `/care.html`. Halaman unit, home, dan login tidak berubah.
- **Layar lebar:** menu di kiri. **Tablet tegak & HP:** menu di bawah. Di HP, filter unit/kategori menjadi dropdown.
- `public/nurse.css` = gaya bersama kedua halaman; `public/care.css` = tambahan care manager; `public/staff-ui.js` = gambar buah per unit (id di `units.json`; id lain memakai lingkaran warna unit); `public/feedback-staff.css` = warna ご意見 khusus di dalam halaman care manager.
- **Font** BIZ UDPゴシック ada di `public/fonts/` (tanpa internet).
- **Foto perawat:** bisa memilih banyak foto sekaligus atau memotret terus, lalu 「保存する」. Foto yang tidak jadi disimpan terhapus otomatis setelah 1 hari. Batas 300 foto per tugas/memo (`MAX_PHOTOS` di `lib/nurse.js`).
- **月次報告:** pilih jenis laporan → tahun/bulan. Hanya periode yang ada datanya yang muncul (`available` dari `/api/care/reports`).
- Nama 記入者 yang pernah dipakai disimpan di perangkat itu saja (localStorage), supaya tinggal ditekan.

## ❓ Panduan interaktif (使い方ガイド)

- Tombol **❓** (di halaman perawat & care manager: 「使い方」) selalu ada di header setiap halaman (home, unit, perawat, care manager) dan di dalam setiap form (catatan, agenda, penghuni, form perawat, form 再入所/pindah unit). Yang dibuka selalu panduan untuk layar yang sedang terbuka.
- Layar digelapkan, tombol asli yang dijelaskan disorot, kotak penjelasan berhuruf besar dengan 「戻る」「次へ」「終わる」.
- **Mode coba sendiri:** di langkah bertanda 👆, staf harus menekan sendiri tombol yang menyala (bagian lain tidak bisa ditekan); ada 「とばす」 kalau mau dilewati. Panduan **tidak pernah menyimpan data**: tombol simpan, ○ (selesai), hapus, 再入所, pindah unit, dan buat laporan hanya dijelaskan, form ditutup dengan 「やめる」.
- Langkah otomatis dilewati kalau tombolnya tidak ada (belum ada penghuni, akun tanpa hak, dll.).
- Halaman unit & home: 3 bahasa (teks di `public/lang/*.js`, kunci `tour.*`). Perawat & care manager: bahasa Jepang (ふりがな tetap jalan).
- Isi panduan ada di `public/tours/` (unit.js, home.js, nurse.js, care.js); mesinnya `public/tour.js` + `tour.css`, tanpa library luar, offline.
- **Setelah mengubah tampilan**, jalankan `node tools/check-tours.js` (cek tombol yang ditunjuk panduan masih ada) dan `node tools/check-lang.js` (cek teks 3 bahasa).

## 🧪 Data dummy (server demo terpisah)

**Data 1 tahun (disarankan).** Server demo dimatikan dulu, lalu:
```bash
node tools/seed-year-demo.js            # membuat folder data-demo (sekitar 15 detik sampai beberapa menit)
KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3001 node server.js
# Windows: set KAIGO_DEMO=1&& set DATA_DIR=data-demo&& set PORT=3001&& node server.js
```
- Isi: 8 unit × 8 penghuni, sekitar 33.000 catatan sejak 12 bulan lalu, 12 退所者, tugas/memo perawat dengan foto luka bertahap (untuk くらべる), ご意見, laporan tiap bulan dan 年度報告. Bulan berjalan sengaja belum dibuatkan laporan.
- Agenda sampai 1 tahun ke depan: 受診, 面会, ulang tahun, acara musiman, agenda mingguan/bulanan.
- Tanggal dihitung dari hari alat dijalankan. Folder sudah ada → tambahkan `--fresh` (folder lama diganti nama, tidak dihapus).
- Pilihan lain: `--no-reports`, `--dir <folder>`, `--port <nomor>`. Alat ini menulis langsung ke database, jadi hanya mau memakai folder yang namanya mengandung `demo`.
- Semua nama fiktif; memo penghuni diawali 【デモ】.

**Data sedikit (lewat API, server demo menyala):**
```bash
node tools/seed-demo.js --url http://localhost:3001        # 8 unit × 5 penghuni, catatan 7 hari, agenda, foto
node tools/seed-nurse-demo.js --url http://localhost:3001  # tugas & memo perawat
node tools/seed-care-demo.js --url http://localhost:3001   # care manager: 4 退所者, laporan bulan lalu & bulan ini
```
Ketiga alat ini menolak port 3000 (server sungguhan) kecuali pakai `--force` (`seed-demo.js` tidak menolak, jadi selalu tulis `--url`).

## 🚪 退所 (penghuni keluar) & 🗂 halaman care manager (`/care.html`)

- **Unit → ⚙️ 管理**: tiap penghuni punya tombol **🚪 退所**. Slot jadi kosong, lalu semua catatan, agenda, foto/video penghuni itu **dipindahkan** ke `data/archive/` (tidak dihapus). Unit tidak bisa melihatnya lagi. Tombol **🗑 削除** hanya muncul untuk penghuni yang belum punya catatan/agenda sama sekali (salah daftar) → masuk tempat sampah unit 30 hari seperti biasa.
- **Halaman perawat**: saat 退所, tugas checklist yang masih jalan otomatis diakhiri dengan alasan 「退所」. Di tab メモ/履歴 penghuni itu tampil dengan pemberitahuan bahwa datanya sudah pindah ke care manager (isi tidak ditampilkan).
- **Care manager** (akun `care`, tombol 🗂 di home) punya tab berikut (ditambah **💬 ご意見**, lihat bagian ご意見ボックス di bawah):
  - **📄 月次報告** — laporan bulanan otomatis setiap tanggal 1 untuk bulan sebelumnya (kalau server mati, dibuat saat server jalan lagi), mulai dari bulan pertama versi ini dipasang. Laporan tahunan (年度, April–Maret) dibuat 1 April dari 12 laporan bulanan: 1 halaman ringkasan + 1 halaman per unit. Isinya hanya angka ringkas per unit dan per penghuni (catatan, 重要, ヒヤリ・事故, 受診 dari kalender, foto, 退所). Data perawat tidak masuk. Angka dibekukan saat dibuat; 「作り直す」 membuat versi baru, versi lama tetap ada. Bulan lama juga bisa dibuat manual. Disimpan selamanya di `data/reports/`. Tombol **📄 開く（印刷）** membuka laporan seperti melihat PDF (halaman A4 putih di atas latar abu-abu, di HP otomatis diperkecil) dengan tombol **🖨 印刷する** dan **⬇ PDF** di atas. Tampilan ini dibuat dari angka yang dibekukan, jadi laporan lama juga tampil dengan desain baru tanpa mengubah angkanya.
  - **🚪 退所者** — daftar penghuni keluar dari semua unit + ukuran data. Per orang: catatan unit (per tahun → bulan), catatan perawat (hanya baca), galeri foto & video (tanda 「看護」 untuk foto perawat) yang bisa dihapus per pilihan atau semua. **🏠 再入所** mengembalikan semua data ke slot kosong (unit mana saja). **🗑 すべて削除** (tekan 2 kali) → tempat sampah care manager; dihapus permanen setelah 30 hari **dan** setelah laporan bulanan untuk bulan 退所 itu ada (kalau belum ada, menunggu).
  - **🔀 ユニット移動** — memindahkan penghuni aktif beserta seluruh datanya (termasuk catatan perawat) ke unit lain.
- **🔒 Masa simpan (⚙️ 設定)** — catatan penghuni yang sudah 退所 **tidak bisa dihapus** sampai masa simpan lewat, dihitung dari tanggal 退所. Bawaan **5 tahun**. Care manager bisa mengubahnya di tab **⚙️ 設定**, tapi **tidak bisa kurang dari 2 tahun** (standar nasional; banyak pemerintah daerah mewajibkan 5 tahun lewat perda, jadi cek aturan setempat dulu). Batas atas 30 tahun. Selama masa simpan, tombol 「すべて削除」 dan tombol hapus foto/video terkunci 🔒, dan di layar tertulis tanggal mulai bisa dihapus. Server juga menolak permintaan hapus (403 `retention`), dan penghapusan otomatis dari tempat sampah care manager menunggu masa simpan lewat. Setiap perubahan angka dicatat (kapan, siapa, dari berapa ke berapa) dan tampil di tab ⚙️ 設定.
- Sebelum setiap 退所 / 再入所 / pindah unit, server otomatis membuat backup `move-<tanggal-jam>-….db` di folder `backups/` masing-masing (40 terakhir disimpan).
- **Pindah dari versi lama**: penghuni yang dulu "dihapus" dan masih ada di tempat sampah unit (dan punya catatan) otomatis dipindahkan ke daftar 退所者 saat server versi ini pertama kali jalan (backup dibuat dulu).
- **PDF**: dibuat dengan browser yang sudah ada di komputer server, tanpa internet — Windows: Microsoft Edge (sudah terpasang), Raspberry Pi/Linux: Chromium. Kalau tidak ditemukan, laporan disimpan sebagai HTML (bisa dibuka lalu dicetak). Lokasi browser lain bisa ditentukan dengan variabel `KAIGO_PDF_BROWSER`.

## 💬 ご意見ボックス (kotak saran, `/feedback.html`)

Tempat semua unit menyampaikan **masalah, harapan, dan keinginan tentang aplikasi**. Tujuannya mengumpulkan aspirasi setiap unit, bukan adu jumlah suara.

- **Masuk dari home**: kotak **💬 ご意見ボックス** di sebelah 📖 マニュアル (semua akun: unit, perawat, care manager). Angka biru = saran yang masih berstatus 受付.
- **Menulis**: pilih jenis **😣 困りごと** (masalah) / **🙏 希望** (harapan) / **💡 要望** (keinginan), tulis judul (maks. 60 huruf) dan detail (boleh kosong). Di atas ada 3 aturan: jangan tulis nama/nomor kamar penghuni, jangan menyalahkan orang, nama penulis tidak tampil (yang tampil hanya nama unit, atau 看護師 / ケアマネジャー).
- **Daftar**: kartu dengan jenis, status, garis setuju/tidak setuju, asal unit, jumlah komentar, dan tanda 新着 kalau ada yang baru. Bisa disaring per status (kotak angka di atas) dan per jenis, dicari, dan diurutkan (paling ramai / terbaru / paling banyak setuju). Daftar diperbarui sendiri tiap ±10 detik.
- **👍 賛成 / 👎 反対**: satu akun satu suara, bisa diganti atau dibatalkan (tekan lagi). Karena satu unit memakai satu akun bersama, suara dihitung **per unit** (maksimal 10: 8 unit + perawat + care manager).
- **Diskusi**: buka kartu → komentar gaya chat. Siapa saja boleh berkomentar berkali-kali; komentar sendiri di kanan (hijau), care manager berwarna coklat, perubahan status tampil di tengah. Ctrl+Enter juga mengirim.
- **Care manager**: tab baru **💬 ご意見** di `/care.html` (dengan angka merah untuk saran 受付). Di dalam saran ada kotak **📋 状態を変える**: 受付 → 検討中 → 承認 → 対応中 → 完了, atau **却下** (alasan wajib). Catatan/alasan muncul di diskusi. Hanya care manager yang bisa mengubah status (server menolak akun lain: 403 `careOnly`). Saran atau komentar yang melanggar aturan bisa **🙈 非表示** (tidak dihapus, bisa dikembalikan; unit lain hanya melihat 「非表示になりました」).
- **Data**: `data/feedback/feedback.db` (tabel `items`, `votes`, `comments`), backup harian `data/feedback/backups/feedback-YYYY-MM-DD.db` (30 hari). Tidak ada data penghuni di sini. ID akun tidak pernah dikirim ke layar.
- **🖨 印刷**: tombol di sebelah kotak urutan. Daftar yang sedang tampil (sesuai saringan status/jenis/kata) dibuka sebagai halaman A4 untuk rapat leader: ringkasan jumlah per status, lalu tiap saran dengan isi, jumlah setuju/tidak setuju, status, alasan 却下, seluruh diskusi, dan kolom kosong 会議メモ. Saran yang disembunyikan tidak ikut dicetak.

## 😀 Ikon menu (emoji) di Raspberry Pi / Linux
Ikon menu (📅 👤 ⚙️ …) adalah emoji. Raspberry Pi OS dan sebagian Linux tidak punya font emoji berwarna, jadi dulu ikonnya kosong atau berupa kotak. Sekarang aplikasi membawa font emoji kecil sendiri (`public/fonts/kaigo-emoji.woff2`, subset Noto Color Emoji, lisensi SIL OFL 1.1, ±70 KB) dan `public/emoji.js` memakainya **hanya** di perangkat yang tidak bisa menampilkan emoji berwarna; iPad, Windows, dan Android tetap memakai emoji bawaannya. Tanpa internet.
- Kalau menambah emoji baru di layar: `python3 tools/build-emoji-font.py` (butuh `pip install fonttools brotli` dan file `NotoColorEmoji.ttf`).
- Untuk mencoba: tambahkan `?emoji=bundled` (paksa font bawaan aplikasi), `?emoji=system` (paksa emoji perangkat), atau `?emoji=auto` (kembali otomatis) ke alamat. Pilihan diingat per perangkat.

## Cara memakai

👉 **Panduan lengkap langkah demi langkah untuk Windows: [SETUP-WINDOWS.md](SETUP-WINDOWS.md)** (termasuk `setup-windows.bat` untuk firewall, jalan otomatis, dan shortcut Desktop).

🐧 **Linux (Ubuntu, Debian, Linux Mint, dll.) sebagai server: [SETUP-LINUX.md](SETUP-LINUX.md)**. `sudo bash setup-linux.sh` memasang Node.js LTS dan membuat server jalan otomatis saat komputer menyala (systemd); `backup.sh` untuk backup ke flashdisk.

🍓 **Raspberry Pi 4/5 sebagai server: [SETUP-RASPBERRY-PI.md](SETUP-RASPBERRY-PI.md)** (skrip pemasangannya sama: `sudo bash setup-linux.sh`).

Ringkasnya:
1. Instal **Node.js** (versi **22.13 ke atas**, pilih LTS terbaru) dari https://nodejs.org/ di komputer server. Setelah itu tidak perlu internet, dan tidak perlu `npm install`.
2. Windows: klik dua kali **`start.bat`**. Linux: `sudo bash setup-linux.sh` (jalan otomatis; lihat SETUP-LINUX.md), atau `./start.sh` untuk mencoba. Mac: `./start.sh`. Penerjemah di Linux/Mac: `./translator/setup-translator.sh` (sekali saja).
3. Di jendela hitam akan muncul alamat, misalnya `http://192.168.1.10:3000`. Buka alamat itu di browser komputer/HP lain yang tersambung ke Wi-Fi yang sama. Alamat ini juga terlihat di bawah tab ⚙️ 管理.
4. Jangan tutup jendela server selama aplikasi dipakai.
5. Agar server otomatis jalan setelah komputer restart (komputer 24 jam): tekan `Win + R`, ketik `shell:startup`, lalu taruh shortcut `start.bat` di folder yang terbuka.

> Jika komputer lain tidak bisa membuka, izinkan Node.js di Windows Firewall (jaringan Private).
> Sebaiknya atur IP komputer server menjadi tetap (static IP) di router agar alamat tidak berubah.

## Data (SQLite)
Semua data ada di folder **`data/`**, dalam database **SQLite** yang sudah ada di dalam Node.js 22.13 ke atas (`node:sqlite`). Jadi **tetap tidak perlu `npm install` dan tidak perlu internet**.

| File | Isi |
|---|---|
| `data/units/<id>/kaigo.db` | catatan, pasien, agenda, dan pengaturan satu unit (tabel `patients`, `notes`, `events`, `settings`, `meta`) |
| `data/units/<id>/uploads/` | foto dan video unit itu |
| `data/nurse/kaigo.db` | halaman perawat (tabel `tasks`, `memos`, `categories`, `task_done`, `audit_log`, `settings`, `meta`) |
| `data/system.db` | akun login dan sesi (tabel `accounts`, `sessions`) |
| `data/feedback/feedback.db` | 💬 ご意見ボックス (tabel `items`, `votes`, `comments`) |
| `…/backups/kaigo-YYYY-MM-DD.db`, `data/backups/system-YYYY-MM-DD.db` | backup harian otomatis, 30 hari |

Selama server berjalan ada juga file `*.db-wal` dan `*.db-shm`. File itu bagian dari database, jangan dihapus.

Cara kerjanya:
- Setiap unit tetap punya **file database sendiri**, jadi catatan unit tidak tercampur.
- Setiap penyimpanan adalah satu transaksi SQLite (mode WAL, `synchronous=FULL`): kalau listrik mati di tengah penyimpanan, data kembali ke keadaan terakhir yang utuh. Hanya baris yang berubah yang ditulis.
- Kalau sebuah database rusak, server menyimpannya sebagai `….broken-…` dan memulihkan dari backup terbaru secara otomatis.
- Saat server ditutup (Ctrl+C / tutup jendela / `systemctl stop`), database ditutup dengan rapi.
- Isi database bisa dilihat dengan aplikasi gratis **DB Browser for SQLite**. Sebaiknya buka salinan dari folder `backups`, bukan file yang sedang dipakai server.
- Uji beban: 100 pengguna sekaligus di 8 unit (total 64.000 catatan, menulis ±100 catatan per menit) berjalan tanpa error, dengan respons umumnya 1–2 ms.

**Pindah dari versi lama (JSON):** cukup timpa file aplikasi (folder `data/` jangan diubah) dan jalankan server. Saat pertama kali jalan, setiap `db.json`, `accounts.json`, dan `sessions.json` dipindahkan otomatis ke SQLite, lalu diberi akhiran `.migrated-TANGGAL` sebagai cadangan (boleh dihapus setelah semua dicek aman).

Untuk backup manual atau pindah komputer: **tutup server dulu**, lalu salin seluruh folder `data/`. Di Linux/Raspberry Pi, `backup.sh` bisa membuat backup walaupun server sedang berjalan.

Port, lokasi data, dan jumlah slot bisa diganti: `PORT=8080 DATA_DIR=D:\kaigo-data SLOTS=12 node server.js`.

> Catatan: data pasien yang dihapus akan hilang permanen 30 hari kemudian. Kalau masih ingin menyimpan catatannya, kembalikan dulu pasiennya (↩️ 元に戻す), lalu cetak.

## Data demo untuk mengecek sistem
Saat server menyala, di terminal lain: `node tools/seed-demo.js` (atau `--url http://ALAMAT:3000`). Skrip login sebagai tiap akun unit dengan password awal; kalau sudah diganti, tambahkan `--passwords kaki=xxxx,ume=yyyy`. Mengisi 8 unit: 5 pasien, ±50 catatan 7 hari terakhir (termasuk jatuh/ヒヤリハット, catatan penting, istilah perawatan untuk uji penerjemah), agenda, dan 3 foto contoh per unit; pasangan unit sebelah juga diatur. Unit yang sudah berisi dilewati (tambah `--force` untuk menambah lagi). Mengulang dari nol: hentikan server lalu hapus folder `data/`.

## Panduan untuk staf (`docs/`)
- `docs/manual-unit-ja.*`, `docs/manual-nurse-ja.*`, `docs/manual-care-ja.*` — **3 manual terpisah** (ユニット 25 hlm, 看護師 21 hlm, ケアマネジャー 24 hlm), bahasa Jepang huruf besar (BIZ UDPゴシック), A4, gaya polos dan profesional: kertas putih, teks hitam, satu warna aksen biru, merah hanya untuk 注意. Tanpa halaman sampul: halaman pertama langsung daftar isi. Semua foto diambil dari tampilan **desktop** (lebar 1280px) versi desain baru halaman perawat dan care manager, dengan nomor biru. Manual unit memuat cara menulis catatan, melihat, agenda, edit + riwayat edit, tempat sampah, 🔔, shift malam (pair), home, 評価・まとめ, ⚙️ 管理 & 退所, ご意見ボックス. Manual perawat & care manager masing-masing memuat **cara menulis catatan di unit**, ditambah 🩺 看護師ページ (termasuk memilih 記入者 setiap kali halaman dibuka) atau halaman care manager (月次報告, 退所者, 移動, 削除記録, 保存期間, pair, status ご意見, semua akun).
- `docs/oshirase-unit-ja.pdf`, `docs/oshirase-nurse-ja.pdf`, `docs/oshirase-care-ja.pdf` — **pengumuman update 1 lembar A4** untuk dibagikan (bahasa Jepang sederhana dengan furigana): apa yang baru, peta menu, hal penting, dan arahan ke 📖 マニュアル. Dibuat dengan `python3 tools/manual/flyers.py`.
- **Manual di dalam aplikasi:** kotak **📖 マニュアル** di home membuka `/manual` → halaman dengan **tab**. Akun **unit** hanya melihat tab ユニット; akun **perawat** hanya melihat tab 看護師; akun **care manager** melihat ketiganya (ケアマネジャー, 看護師, ユニット). Server juga menolak file manual yang bukan haknya (403 `manualRole`). Tombol **⬇ PDF・印刷** membuka PDF tab yang sedang dibuka.
- **Membuat ulang manual** (untuk pengembang, butuh Python + Playwright + Chrome): jalankan server demo dengan data contoh, lalu `node tools/manual/prep.js http://localhost:3920`, `python3 tools/manual/capture.py http://localhost:3920`, `python3 tools/manual/build.py http://localhost:3920` (PDF dibuat lewat server demo supaya huruf BIZ UDPゴシック terbaca). Data contoh terbaik: `node tools/seed-year-demo.js`.
- `docs/kinkyu-ja.pdf` — **lembar darurat 1 halaman A4** 「介護日記が ひらかないとき」. Ini satu-satunya yang tetap **dicetak** dan ditempel di dekat komputer server, karena saat server mati manual di dalam aplikasi juga tidak bisa dibuka. Isinya: langkah cek berurutan (端末 lain → listrik → jendela hitam → restart), catat di kertas selama aplikasi mati, setelah listrik padam, hal yang tidak boleh dilakukan (folder `data`), dan backup mingguan ke flashdisk. Isi kolom tempat server, alamat, dan 2 orang yang dihubungi dengan pulpen. Versi HTML: `docs/kinkyu-ja.html`.
- Sampul punya kolom untuk nama unit dan ID login. Password jangan ditulis di panduan.

## Catatan
- Versi demo (iPad) ada di proyek lama dan belum dipindah ke sini.
- Cek kelengkapan kamus bahasa: `node tools/check-lang.js`.
