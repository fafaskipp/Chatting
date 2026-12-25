# Kaigo Nikki 8 unit - kembali ke versi sebelumnya (dijalankan lewat rollback.bat)
#
# update.bat menyimpan program + data di _versions\<tanggal> sebelum memasang versi baru.
# Skrip ini mengembalikan program dari sana, dan (kalau dipilih) datanya juga.
# Sebelum mengembalikan, kondisi sekarang disimpan dulu, jadi rollback pun bisa dibatalkan.
#
# Hanya huruf ASCII di file ini, supaya Windows PowerShell 5.1 membacanya dengan benar.
param(
  [string]$App = '',
  [int]$Pick = 0,            # nomor versi di daftar (1 = paling baru)
  [string]$RestoreData = '', # 'yes' / 'no' (kalau kosong: ditanya)
  [int]$Port = 0,
  [switch]$Yes
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'update-common.ps1')

if (-not $App) { $App = Split-Path -Parent $PSScriptRoot }
$App = (Resolve-Path -LiteralPath $App).Path.TrimEnd('\', '/')
$Port = Get-Port $Port
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'

function Finish([int]$code) {
  Say
  if (-not $Yes) { Read-Host '  Tekan Enter untuk menutup jendela ini' | Out-Null }
  exit $code
}

try {
  Say
  Say '=== Kembali ke versi sebelumnya (Kaigo Nikki) ==='
  Say
  $root = Join-Path $App '_versions'
  $list = @()
  if (Test-Path -LiteralPath $root) {
    $list = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'app/server.js') } | Sort-Object Name -Descending)
  }
  if ($list.Count -eq 0) { Say 'Belum ada versi lama yang tersimpan. (Versi lama dibuat otomatis oleh update.bat.)'; Finish 1 }

  Say 'Versi yang tersimpan:'
  for ($i = 0; $i -lt $list.Count; $i++) {
    $note = ''
    $infoFile = Join-Path $list[$i].FullName 'info.txt'
    if (Test-Path -LiteralPath $infoFile) { $note = ((Get-Content -LiteralPath $infoFile) | Where-Object { $_ -like 'Catatan*' } | Select-Object -First 1) -replace '^Catatan\s*:\s*', '' }
    Say ('  ' + ($i + 1) + '. ' + $list[$i].Name + '   ' + $note)
  }
  Say
  if ($Pick -le 0) {
    if ($Yes) { $Pick = 1 } else {
      $a = Read-Host '  Nomor versi yang mau dipakai (Enter = 1, yang paling baru)'
      $Pick = if ([string]::IsNullOrWhiteSpace($a)) { 1 } else { [int]$a }
    }
  }
  if ($Pick -lt 1 -or $Pick -gt $list.Count) { throw 'Nomor versi tidak ada di daftar.' }
  $snap = $list[$Pick - 1].FullName
  $snapName = $list[$Pick - 1].Name
  $hasData = Test-Path -LiteralPath (Join-Path $snap 'data')

  $withData = $false
  if ($hasData) {
    Say 'Data (catatan, pasien, agenda) juga mau dikembalikan?'
    Say '  N (disarankan) = hanya program yang dikembalikan. Data sekarang tetap dipakai.'
    Say ('  Y = data kembali ke kondisi ' + $snapName + '. Catatan yang ditulis SETELAH itu tidak tampil lagi')
    Say '      (tidak dihapus: disimpan di folder _versions, bisa diambil lagi).'
    Say '  Pilih Y hanya kalau aplikasi tetap error setelah program saja yang dikembalikan.'
    if ($RestoreData) { $withData = ($RestoreData -eq 'yes') } else { $withData = Ask-YesNo 'Kembalikan data juga?' $false -Auto:$Yes }
  }
  Say
  $what = if ($withData) { 'program DAN data' } else { 'program saja' }
  if (-not (Ask-YesNo ('Kembalikan ' + $what + ' ke versi ' + $snapName + '?') $true -Auto:$Yes)) { Say 'Dibatalkan. Tidak ada yang diubah.'; Finish 1 }

  if (Test-Server $Port) {
    Say 'Mematikan server...'
    if (-not (Stop-KaigoServer $Port)) { throw 'Server tidak mau berhenti. Tutup jendela hitam Kaigo Nikki secara manual, lalu jalankan rollback.bat lagi.' }
  }

  # Simpan kondisi sekarang dulu, supaya rollback ini juga bisa dibatalkan.
  $now = Save-Snapshot $App ($stamp + '_sebelum-rollback') ('kondisi sebelum kembali ke ' + $snapName)

  Say ('Mengembalikan program dari ' + $snapName + ' ...')
  Restore-Code $App $snap
  if ($withData) {
    Say ('Mengembalikan data dari ' + $snapName + ' ...')
    # Data sekarang dipindahkan utuh ke snapshot "sebelum-rollback" (menggantikan salinannya), jadi tidak tersimpan dua kali.
    Remove-Item -LiteralPath (Join-Path $now 'data') -Recurse -Force -ErrorAction SilentlyContinue
    Restore-Data $App $snap (Join-Path $now 'data')
  }
  Good 'Selesai dikembalikan.'
  Say

  Say 'Menyalakan server...'
  Start-KaigoServer $App
  if (Wait-Server $Port 60) {
    Good ('Server menyala dengan versi ' + $snapName + '.')
  } else {
    Warn 'Server tidak menyala. Klik dua kali start.bat dan foto pesan error di jendela hitam.'
  }
  Say ('Kondisi sebelum rollback disimpan di _versions\' + (Split-Path -Leaf $now))
  Finish 0
}
catch {
  Say
  Warn ('Error: ' + $_.Exception.Message)
  Say 'Foto layar ini dan kirim ke penanggung jawab aplikasi.'
  Finish 1
}
