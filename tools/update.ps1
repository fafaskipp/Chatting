# Kaigo Nikki 8 unit - update ke versi baru (dijalankan lewat update.bat)
#
# Urutan kerja:
#   1. Cari file ZIP versi baru (di-drag ke update.bat, atau dicari di folder Downloads)
#   2. Matikan server
#   3. Simpan program + data yang sekarang ke _versions\<tanggal>   (untuk rollback.bat)
#   4. (Pilihan) backup data ke flashdisk
#   5. Salin program baru. Folder data, units.json, dan nurse.json TIDAK ditimpa
#   6. Nyalakan server lagi dan cek. Kalau tidak menyala: otomatis kembali ke versi lama
#
# Hanya huruf ASCII di file ini, supaya Windows PowerShell 5.1 membacanya dengan benar.
param(
  [string]$Source = '',     # file ZIP atau folder hasil extract
  [string]$App = '',        # folder aplikasi (bawaan: folder di atas tools)
  [string]$UsbDrive = '',   # huruf flashdisk (contoh E) atau folder tujuan backup
  [int]$Port = 0,
  [switch]$Yes              # jawab semua pertanyaan dengan pilihan bawaan (untuk tes)
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'update-common.ps1')

$GithubZip = 'https://github.com/fafaskipp/Chatting/archive/refs/heads/kaigo-multi-unit.zip'
$Keep = @('units.json', 'nurse.json')   # pengaturan fasilitas: tidak ditimpa oleh versi baru
$KeepVersions = 3

if (-not $App) { $App = Split-Path -Parent $PSScriptRoot }
$App = (Resolve-Path -LiteralPath $App).Path.TrimEnd('\', '/')
$Port = Get-Port $Port
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$temp = Join-Path ([System.IO.Path]::GetTempPath()) ('kaigo-update-' + $stamp)
$stage = 'start'
$snap = ''
$serverWasRunning = $false

function Finish([int]$code) {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
  Say
  if (-not $Yes) { Read-Host '  Tekan Enter untuk menutup jendela ini' | Out-Null }
  exit $code
}

function Find-AppRoot([string]$dir) {
  if (Test-Path -LiteralPath (Join-Path $dir 'server.js')) { return $dir }
  foreach ($sub in Get-ChildItem -LiteralPath $dir -Directory) {
    if (Test-Path -LiteralPath (Join-Path $sub.FullName 'server.js')) { return $sub.FullName }
  }
  return ''
}

try {
  Say
  Say '=== Update Kaigo Nikki (8 unit) ==='
  Say ('Folder aplikasi: ' + $App)
  Say
  if (-not (Test-Path -LiteralPath (Join-Path $App 'server.js'))) { throw 'server.js tidak ada di folder aplikasi. Taruh update.bat di folder yang sama dengan start.bat.' }

  # ---- 1. Cari versi baru ----
  $stage = 'find'
  if ($Source -and -not (Test-Path -LiteralPath $Source)) { throw ('File tidak ditemukan: ' + $Source) }
  if (-not $Source) {
    $places = @((Split-Path -Parent $App), $App)
    if ($env:USERPROFILE) { $places = @((Join-Path $env:USERPROFILE 'Downloads')) + $places }
    $zip = $places | Where-Object { Test-Path -LiteralPath $_ } |
      ForEach-Object { Get-ChildItem -LiteralPath $_ -File -Filter 'Chatting*.zip' -ErrorAction SilentlyContinue } |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($zip) {
      Say ('File versi baru ditemukan: ' + $zip.FullName)
      Say ('    tanggal download: ' + $zip.LastWriteTime.ToString('yyyy-MM-dd HH:mm'))
      if (Ask-YesNo 'Pakai file ini?' $true -Auto:$Yes) { $Source = $zip.FullName }
    }
  }
  if (-not $Source) {
    Say 'Tidak ada file ZIP versi baru.'
    if (Ask-YesNo 'Download versi terbaru dari GitHub sekarang? (butuh internet)' $false -Auto:$Yes) {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      New-Item -ItemType Directory -Force -Path $temp | Out-Null
      $Source = Join-Path $temp 'Chatting-kaigo-multi-unit.zip'
      Say 'Mendownload...'
      Invoke-WebRequest -Uri $GithubZip -OutFile $Source -UseBasicParsing
    } else {
      Say
      Say 'Cara memberi versi baru:'
      Say ('  1. Download ZIP dari ' + $GithubZip)
      Say '  2. Tarik (drag) file ZIP itu ke atas update.bat, atau biarkan di folder Downloads'
      Say '     lalu klik dua kali update.bat lagi.'
      Finish 1
    }
  }

  # ---- 2. Extract dan periksa ----
  $stage = 'check'
  if ((Get-Item -LiteralPath $Source).PSIsContainer) {
    $newRoot = Find-AppRoot (Resolve-Path -LiteralPath $Source).Path
  } else {
    Say 'Membuka ZIP...'
    $ex = Join-Path $temp 'extract'
    New-Item -ItemType Directory -Force -Path $ex | Out-Null
    Expand-Archive -LiteralPath $Source -DestinationPath $ex -Force
    $newRoot = Find-AppRoot $ex
  }
  if (-not $newRoot) { throw 'Di dalam ZIP tidak ada server.js. Apakah ini benar file Kaigo Nikki?' }
  if ((Resolve-Path -LiteralPath $newRoot).Path.TrimEnd('\', '/') -eq $App) { throw 'Itu folder aplikasi yang sedang dipakai, bukan versi baru.' }
  $pkg = Get-Content -LiteralPath (Join-Path $newRoot 'package.json') -Raw -ErrorAction SilentlyContinue
  if (-not $pkg -or $pkg -notmatch '"name": *"kaigo-nikki') { throw 'package.json versi baru bukan Kaigo Nikki.' }
  if ((Test-Path -LiteralPath (Join-Path $App 'units.json')) -and -not (Test-Path -LiteralPath (Join-Path $newRoot 'units.json'))) {
    throw 'File ini versi 1 unit (tidak ada units.json). Download dari branch kaigo-multi-unit.'
  }
  Good 'Versi baru siap dipasang.'
  Say

  # ---- 3. Matikan server ----
  $stage = 'stop'
  if (Test-Server $Port) {
    $serverWasRunning = $true
    Warn ('Server sedang berjalan (port ' + $Port + ').')
    Say 'Selama update (beberapa menit) staf tidak bisa membuka aplikasi.'
    Say 'Catatan yang sedang ditulis tapi belum disimpan akan hilang.'
    if (-not (Ask-YesNo 'Matikan server sekarang dan lanjut update?' $true -Auto:$Yes)) { Say 'Update dibatalkan. Tidak ada yang diubah.'; Finish 1 }
    if (-not (Stop-KaigoServer $Port)) { throw 'Server tidak mau berhenti. Tutup jendela hitam Kaigo Nikki secara manual, lalu jalankan update.bat lagi.' }
    Good 'Server dimatikan.'
  }
  Say

  # ---- 4. Simpan versi sekarang ----
  $stage = 'snapshot'
  $snap = Save-Snapshot $App $stamp ('sebelum update dari ' + (Split-Path -Leaf $Source))
  Good 'Versi sekarang tersimpan. Kalau ada masalah, jalankan rollback.bat.'
  Say

  # ---- 5. Backup ke flashdisk (pilihan) ----
  $stage = 'usb'
  $usb = $UsbDrive
  if (-not $usb -and -not $Yes) {
    Say 'Backup ke flashdisk sangat disarankan (kalau hardisk komputer ini rusak, data tetap aman).'
    $usb = Read-Host '  Huruf flashdisk (contoh E), atau langsung Enter untuk lewati'
  }
  if ($usb) {
    $usb = $usb.Trim()
    if ($usb -match '^[A-Za-z]:?$') { $usb = $usb.Substring(0, 1).ToUpperInvariant() + ':\' }
    if (-not (Test-Path -LiteralPath $usb)) {
      Warn ('Flashdisk ' + $usb + ' tidak ditemukan. Backup flashdisk dilewati (data tetap tersimpan di _versions).')
    } elseif (Test-Path -LiteralPath (Join-Path $snap 'data')) {
      $dest = Join-Path $usb ('kaigo-backup-' + $stamp)
      Say ('Menyalin data ke ' + $dest + ' ...')
      $r = Copy-Tree -Src (Join-Path $snap 'data') -Dst $dest
      Good ('Backup flashdisk selesai: ' + $r.Files + ' file, ' + (Format-Size $r.Bytes))
    }
    Say
  }

  # ---- 6. Pasang versi baru ----
  $stage = 'copy'
  $keepNow = @($Keep | Where-Object { Test-Path -LiteralPath (Join-Path $App $_) })
  Say 'Memasang program baru...'
  $n = Copy-Tree -Src $newRoot -Dst $App -SkipPrefix @('data/', '_versions/') -SkipFile $keepNow
  Good ([string]$n.Files + ' file program diperbarui.')
  if ($keepNow.Count) { Say ('Pengaturan fasilitas tidak diubah: ' + ($keepNow -join ', ')) }
  Say

  # ---- 7. Nyalakan dan cek ----
  $stage = 'verify'
  Say 'Menyalakan server dan mengecek...'
  Start-KaigoServer $App
  if (Wait-Server $Port 60) {
    Good 'Server menyala dengan versi baru.'
    Remove-OldSnapshots $App $KeepVersions
    Say
    Say '=== Update selesai ==='
    Say ('Buka http://localhost:' + $Port + ' dan cek beberapa halaman.')
    Say 'Kalau ada yang aneh, klik dua kali rollback.bat untuk kembali ke versi sebelumnya.'
    Finish 0
  }

  # ---- Gagal: kembali otomatis ----
  $stage = 'rollback'
  Warn 'Server versi baru tidak menyala dalam 60 detik.'
  Say 'Mengembalikan versi lama secara otomatis...'
  Stop-KaigoServer $Port | Out-Null
  Restore-Code $App $snap
  # Data juga dikembalikan: versi baru belum bisa dipakai siapa pun, jadi tidak ada catatan baru yang hilang.
  if (Test-Path -LiteralPath (Join-Path $snap 'data')) { Restore-Data $App $snap (Join-Path $snap 'data-setelah-update-gagal') }
  Start-KaigoServer $App
  if (Wait-Server $Port 60) {
    Good 'Versi lama menyala lagi. Aplikasi bisa dipakai seperti sebelum update.'
  } else {
    Warn 'Versi lama juga tidak menyala. Klik dua kali start.bat dan foto pesan error di jendela hitam.'
  }
  Say 'Update GAGAL. Foto layar ini dan kirim ke penanggung jawab aplikasi.'
  Finish 1
}
catch {
  Say
  Warn ('Error: ' + $_.Exception.Message)
  switch ($stage) {
    { $_ -in @('start', 'find', 'check', 'stop') } { Say 'Program dan data TIDAK diubah.' }
    { $_ -in @('snapshot', 'usb') } { Say 'Program dan data TIDAK diubah (hanya penyimpanan cadangan yang gagal).' }
    'copy' {
      Say 'Penyalinan program baru gagal di tengah jalan. Mengembalikan versi lama...'
      try { Restore-Code $App $snap; Good 'Program versi lama dikembalikan. Data tidak diubah.' }
      catch { Warn ('Gagal mengembalikan: ' + $_.Exception.Message + '. Jalankan rollback.bat.') }
    }
    default { Say 'Jalankan rollback.bat untuk kembali ke versi sebelumnya.' }
  }
  if ($serverWasRunning -and $stage -ne 'verify' -and $stage -ne 'rollback' -and -not (Test-Server $Port)) {
    Say 'Menyalakan server lagi...'
    Start-KaigoServer $App
    if (Wait-Server $Port 60) { Good 'Server menyala lagi.' } else { Warn 'Server tidak menyala. Klik dua kali start.bat.' }
  }
  Finish 1
}
