// 前の版（JSON で保存していた版）の記録を、いまの版（SQLite）に入れる
//
//   node tools/import-json.js --from <場所> --unit <ユニットID> [--replace]
//
//   <場所> はどれでもよい：
//     ・1ユニット版の data フォルダ（db.json と uploads/ がある）
//     ・8ユニット版（JSON のころ）の data/units/<ID> フォルダ
//     ・db.json のファイルそのもの（写真は同じフォルダの uploads/ から）
//   <ユニットID> は units.json の id（momo, ume, kaki …）
//
// ・サーバーを止めてから使う（動いているときは、やめる）
// ・入れる先のユニットに、もう利用者・記録・予定があるときは、まちがい防止でやめる。
//   --replace をつけると、いまの kaigo.db を backups/ に「kaigo-before-import-日付.db」として残してから、入れかえる
// ・この道具は、db.json と写真をユニットのフォルダに置くだけ。サーバーを起動したときに、
//   いつもの「JSON → SQLite の引っ越し」（lib/sqlite-db.js）が1回だけ動いて、SQLite に入る
// ・元のファイルは動かさない・消さない（コピーするだけ）
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UNITS_FILE = process.env.UNITS_FILE || path.join(ROOT, 'units.json');
const PORT = Number(process.env.PORT) || 3000;

const args = process.argv.slice(2);
const val = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : '');
const FROM = val('--from');
const UNIT = val('--unit');
const REPLACE = args.includes('--replace');

const say = (s) => console.log('  ' + s);
const show = (f) => (path.relative(ROOT, f).startsWith('..') ? f : path.relative(ROOT, f));
process.removeAllListeners('warning'); // node:sqlite の「実験中」の注意を出さない
function stop(msg) {
  console.log('  [!] ' + msg);
  process.exit(1);
}

// サーバーが動いているか（動いていたら、ファイルを入れかえてはいけない）
function serverRunning() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/started', timeout: 1500 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

// いまの kaigo.db に、どれだけ入っているか
function countSqlite(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const n = (t) => {
      try {
        return db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
      } catch {
        return 0;
      }
    };
    return { patients: n('patients'), notes: n('notes'), events: n('events') };
  } finally {
    db.close();
  }
}

(async () => {
  if (!FROM || !UNIT) {
    console.log('  Cara pakai: node tools/import-json.js --from <folder data lama atau db.json> --unit <ID unit> [--replace]');
    console.log('  Contoh:     node tools/import-json.js --from /media/usb/data --unit momo');
    process.exit(1);
  }

  // ---- 入れる先のユニット ----
  let unitsCfg;
  try {
    unitsCfg = JSON.parse(fs.readFileSync(UNITS_FILE, 'utf8'));
  } catch {
    stop(`units.json tidak bisa dibaca (${UNITS_FILE}).`);
  }
  const list = Array.isArray(unitsCfg) ? unitsCfg : unitsCfg.units || [];
  const unit = list.find((u) => u.id === UNIT);
  if (!unit) stop(`Unit "${UNIT}" tidak ada di units.json. Pilihan: ${list.map((u) => u.id).join(', ')}`);

  // ---- 前のデータの場所 ----
  const src = path.resolve(FROM);
  if (!fs.existsSync(src)) stop(`Tidak ditemukan: ${src}`);
  const jsonFile = fs.statSync(src).isDirectory() ? path.join(src, 'db.json') : src;
  if (!fs.existsSync(jsonFile)) {
    if (fs.existsSync(path.join(src, 'units'))) stop(`Ini folder data 8 unit. Tunjuk satu unit, contoh: --from ${path.join(src, 'units', UNIT)}`);
    stop(`db.json tidak ada di ${src}`);
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  } catch {
    stop(`${jsonFile} rusak (bukan JSON yang benar). Coba file di folder backups/ (db-tanggal.json) dengan --from <file itu>.`);
  }
  if (!data || !Array.isArray(data.patients) || !Array.isArray(data.notes)) stop(`${jsonFile} bukan data catatan kaigo (tidak ada patients/notes).`);
  const uploadsFrom = path.join(path.dirname(jsonFile), 'uploads');
  const used = new Set(
    [...data.notes, ...(data.events || [])].flatMap((x) => (Array.isArray(x.media) ? x.media.map((m) => m && m.file) : [])).filter(Boolean)
  );
  const alive = (x) => !x.deletedAt;
  say(`Data lama: ${jsonFile}`);
  say(`  penghuni ${data.patients.filter(alive).length} (+${data.patients.filter((x) => !alive(x)).length} di tempat sampah), catatan ${data.notes.filter(alive).length}, jadwal ${(data.events || []).filter(alive).length}, foto/video ${used.size}`);

  // ---- サーバーは止まっているか ----
  if (await serverRunning()) stop(`Server masih jalan (port ${PORT}). Matikan dulu: sudo systemctl stop kaigo-nikki  (Windows: tutup jendela server)`);

  // ---- いまのユニットのデータ ----
  const dir = path.join(DATA_DIR, 'units', UNIT);
  const dbFile = path.join(dir, 'kaigo.db');
  const backupDir = path.join(dir, 'backups');
  const uploadDir = path.join(dir, 'uploads');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  if (fs.existsSync(path.join(dir, 'db.json'))) stop(`Sudah ada db.json yang menunggu dipindahkan di ${dir}. Jalankan server sekali dulu.`);
  if (fs.existsSync(dbFile)) {
    const now = countSqlite(dbFile);
    const has = now.patients + now.notes + now.events > 0;
    if (has && !REPLACE) {
      stop(
        `Unit "${UNIT}" sudah berisi data (penghuni ${now.patients}, catatan ${now.notes}, jadwal ${now.events}).\n` +
          '      Data lama dan data sekarang tidak bisa digabung. Kalau data sekarang boleh diganti, tambahkan --replace\n' +
          '      (data sekarang tidak dihapus, disimpan di folder backups/ unit itu).'
      );
    }
    const day = new Date().toISOString().slice(0, 10);
    let target = path.join(backupDir, `kaigo-before-import-${day}.db`);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(backupDir, `kaigo-before-import-${day}-${i}.db`);
    fs.renameSync(dbFile, target);
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.renameSync(dbFile + ext, target + ext);
    say(`Data sekarang disimpan ke ${show(target)}`);
  }

  // ---- 写真・動画をコピー ----
  let copied = 0;
  let missing = 0;
  for (const f of used) {
    const name = path.basename(f);
    const from = path.join(uploadsFrom, name);
    const to = path.join(uploadDir, name);
    if (!fs.existsSync(from)) {
      missing++;
      continue;
    }
    if (!fs.existsSync(to)) fs.copyFileSync(from, to);
    copied++;
  }

  // ---- db.json を置く（サーバーの起動時に SQLite へ） ----
  fs.copyFileSync(jsonFile, path.join(dir, 'db.json'));
  say(`Disalin ke ${show(dir)}/: db.json dan ${copied} foto/video${missing ? ` (${missing} file foto tidak ditemukan di ${uploadsFrom})` : ''}.`);
  say('Sekarang jalankan server lagi (sudo systemctl start kaigo-nikki, atau start.bat).');
  say(`Saat mulai, server memindahkan db.json ke SQLite sekali, lalu mengganti namanya jadi db.json.migrated-<tanggal>.`);
})().catch((err) => stop(err.message));
