# Kaigo Nikki - fungsi bersama untuk update.ps1 dan rollback.ps1
# Hanya huruf ASCII di file ini, supaya Windows PowerShell 5.1 membacanya dengan benar.

$script:IsWin = ($env:OS -eq 'Windows_NT')

function Say([string]$text = '') { Write-Host ('  ' + $text) }
function Warn([string]$text) { Write-Host ('  [!] ' + $text) -ForegroundColor Yellow }
function Good([string]$text) { Write-Host ('  [OK] ' + $text) -ForegroundColor Green }

function Ask-YesNo([string]$question, [bool]$default, [switch]$Auto) {
  if ($Auto) { return $default }
  $hint = if ($default) { '(Y/n)' } else { '(y/N)' }
  while ($true) {
    $a = Read-Host ('  ' + $question + ' ' + $hint)
    if ([string]::IsNullOrWhiteSpace($a)) { return $default }
    switch -Regex ($a.Trim()) {
      '^(y|ya|yes|iya)$' { return $true }
      '^(n|no|tidak|t|nggak|gak)$' { return $false }
    }
    Say 'Ketik Y (ya) atau N (tidak).'
  }
}

function Norm([string]$p) { return ($p -replace '\\', '/').TrimStart('/') }

# Bagian folder aplikasi yang BUKAN program: tidak ikut disalin sebagai "versi program".
$script:NotCode = @('data/', '_versions/', 'node_modules/', 'translator/venv/', 'translator/model/', 'translator/wheels/')

function Test-Skip([string]$rel, [string[]]$prefixes, [string[]]$files, [string[]]$segments) {
  $r = (Norm $rel).ToLowerInvariant()
  foreach ($p in $prefixes) { if ($r.StartsWith($p.ToLowerInvariant())) { return $true } }
  foreach ($f in $files) { if ($r -eq (Norm $f).ToLowerInvariant()) { return $true } }
  foreach ($s in $segments) { if (('/' + $r + '/').Contains('/' + $s.ToLowerInvariant() + '/')) { return $true } }
  return $false
}

# Menyalin isi folder $src ke $dst. Mengembalikan jumlah file dan byte, lalu memastikan semuanya tersalin.
function Copy-Tree {
  param(
    [string]$Src, [string]$Dst,
    [string[]]$SkipPrefix = @(), [string[]]$SkipFile = @(), [string[]]$SkipSegment = @()
  )
  $srcFull = (Resolve-Path -LiteralPath $Src).Path.TrimEnd('\', '/')
  $count = 0; $bytes = [int64]0
  New-Item -ItemType Directory -Force -Path $Dst | Out-Null
  foreach ($f in Get-ChildItem -LiteralPath $srcFull -Recurse -Force -File) {
    $rel = $f.FullName.Substring($srcFull.Length).TrimStart('\', '/')
    if (Test-Skip $rel $SkipPrefix $SkipFile $SkipSegment) { continue }
    $target = Join-Path $Dst $rel
    $dir = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Copy-Item -LiteralPath $f.FullName -Destination $target -Force
    $copied = Get-Item -LiteralPath $target -Force
    if ($copied.Length -ne $f.Length) { throw ('File tidak tersalin utuh: ' + $rel) }
    $count++; $bytes += $f.Length
  }
  return [pscustomobject]@{ Files = $count; Bytes = $bytes }
}

function Format-Size([int64]$b) {
  if ($b -ge 1GB) { return ('{0:N1} GB' -f ($b / 1GB)) }
  if ($b -ge 1MB) { return ('{0:N1} MB' -f ($b / 1MB)) }
  return ('{0:N0} KB' -f [math]::Ceiling($b / 1KB))
}

# Server dianggap hidup kalau alamatnya menjawab apa saja (halaman login, redirect, dll.).
function Test-Server([int]$Port) {
  try {
    $req = [System.Net.HttpWebRequest]::Create('http://127.0.0.1:' + $Port + '/')
    $req.AllowAutoRedirect = $false
    $req.Timeout = 3000
    $resp = $req.GetResponse(); $resp.Close(); return $true
  } catch [System.Net.WebException] {
    if ($_.Exception.Response) { $_.Exception.Response.Close(); return $true }
    return $false
  } catch { return $false }
}

function Get-KaigoProcesses {
  if ($script:IsWin) {
    $all = @(Get-CimInstance Win32_Process)
    $node = @($all | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\.js' })
    $py = @($all | Where-Object { $_.CommandLine -match 'translate_server\.py' })
    $cmd = @()
    foreach ($n in $node) {
      $cmd += @($all | Where-Object { $_.ProcessId -eq $n.ParentProcessId -and $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'start\.bat' })
    }
    return @($node + $py + $cmd | ForEach-Object { [int]$_.ProcessId } | Select-Object -Unique)
  }
  return @(Get-Process | Where-Object { ($_.ProcessName -eq 'node' -and $_.CommandLine -match 'server\.js') -or ($_.ProcessName -like 'python*' -and $_.CommandLine -match 'translate_server\.py') } | ForEach-Object { $_.Id })
}

# Mematikan server Kaigo Nikki (node server.js), penerjemah, dan jendela hitam start.bat.
function Stop-KaigoServer([int]$Port) {
  foreach ($id in Get-KaigoProcesses) {
    try { Stop-Process -Id $id -Force -ErrorAction Stop } catch { }
  }
  for ($i = 0; $i -lt 20; $i++) {
    if (-not (Test-Server $Port)) { Start-Sleep -Seconds 1; return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

# Menyalakan server seperti jalan otomatis Windows: start.bat --no-browser, jendela diperkecil.
function Start-KaigoServer([string]$App) {
  if ($script:IsWin) {
    $bat = Join-Path $App 'start.bat'
    Start-Process -FilePath $env:ComSpec -ArgumentList ('/c ""' + $bat + '" --no-browser"') -WorkingDirectory $App -WindowStyle Minimized | Out-Null
  } else {
    $log = Join-Path $App 'data/server-start.log'
    Start-Process -FilePath 'node' -ArgumentList 'server.js' -WorkingDirectory $App -RedirectStandardOutput $log -RedirectStandardError ($log + '.err') | Out-Null
  }
}

function Wait-Server([int]$Port, [int]$Seconds) {
  for ($i = 0; $i -lt $Seconds; $i++) {
    if (Test-Server $Port) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

# Menyimpan program + data saat ini ke _versions\<waktu>. Dipakai sebelum update dan sebelum rollback.
function Save-Snapshot([string]$App, [string]$Name, [string]$Note) {
  $snap = Join-Path (Join-Path $App '_versions') $Name
  Say ('Menyimpan program yang sekarang ke _versions\' + $Name + '\app ...')
  $c = Copy-Tree -Src $App -Dst (Join-Path $snap 'app') -SkipPrefix $script:NotCode -SkipSegment @('__pycache__')
  Say ('    ' + $c.Files + ' file')
  $dataDir = Join-Path $App 'data'
  $hasData = Test-Path -LiteralPath $dataDir
  if ($hasData) {
    Say ('Menyimpan data yang sekarang ke _versions\' + $Name + '\data ...')
    $d = Copy-Tree -Src $dataDir -Dst (Join-Path $snap 'data') -SkipSegment @('backups')
    Say ('    ' + $d.Files + ' file, ' + (Format-Size $d.Bytes))
  }
  $info = @(
    ('Waktu    : ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')),
    ('Komputer : ' + [Environment]::MachineName),
    ('Catatan  : ' + $Note),
    ('Data     : ' + $(if ($hasData) { 'ikut disimpan (tanpa folder backups harian)' } else { 'tidak ada folder data' }))
  )
  Set-Content -LiteralPath (Join-Path $snap 'info.txt') -Value $info -Encoding ASCII
  return $snap
}

# Mengembalikan program dari snapshot. File pengaturan dan folder data tidak disentuh di sini.
function Restore-Code([string]$App, [string]$Snap) {
  Copy-Tree -Src (Join-Path $Snap 'app') -Dst $App | Out-Null
}

# Mengganti folder data dengan salinan di snapshot. Data yang sekarang dipindahkan dulu ke $KeepAs.
function Restore-Data([string]$App, [string]$Snap, [string]$KeepAs) {
  $src = Join-Path $Snap 'data'
  if (-not (Test-Path -LiteralPath $src)) { throw 'Snapshot ini tidak berisi data.' }
  $dataDir = Join-Path $App 'data'
  if (Test-Path -LiteralPath $dataDir) {
    $parent = Split-Path -Parent $KeepAs
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    Move-Item -LiteralPath $dataDir -Destination $KeepAs
  }
  Copy-Tree -Src $src -Dst $dataDir | Out-Null
  # Folder backups harian tidak ada di snapshot: ambil kembali dari data yang dipindahkan, supaya riwayatnya tidak hilang.
  if (Test-Path -LiteralPath $KeepAs) {
    foreach ($b in Get-ChildItem -LiteralPath $KeepAs -Recurse -Directory -Force | Where-Object { $_.Name -eq 'backups' }) {
      $rel = $b.FullName.Substring($KeepAs.TrimEnd('\', '/').Length).TrimStart('\', '/')
      Copy-Tree -Src $b.FullName -Dst (Join-Path $dataDir $rel) | Out-Null
    }
  }
}

function Remove-OldSnapshots([string]$App, [int]$Keep) {
  $root = Join-Path $App '_versions'
  if (-not (Test-Path -LiteralPath $root)) { return }
  $old = @(Get-ChildItem -LiteralPath $root -Directory | Sort-Object Name -Descending | Select-Object -Skip $Keep)
  foreach ($o in $old) {
    try { Remove-Item -LiteralPath $o.FullName -Recurse -Force -ErrorAction Stop; Say ('Versi lama dihapus: ' + $o.Name) } catch { Warn ('Tidak bisa menghapus ' + $o.Name) }
  }
}

function Get-Port([int]$Port) {
  if ($Port -gt 0) { return $Port }
  if ($env:PORT) { return [int]$env:PORT }
  return 3000
}
