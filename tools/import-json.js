// 前の版（JSON で保存していた版）の記録を、いまの版（SQLite）のユニットに「足す」
//
//   node tools/import-json.js --from <場所> --unit <ユニットID> [--yes]
//
//   <場所> はどれでもよい：
//     ・1ユニット版の data フォルダ（db.json と uploads/ がある）
//     ・8ユニット版（JSON のころ）の data/units/<ID> フォルダ
//     ・db.json のファイルそのもの（写真は同じフォルダの uploads/ から）
//   <ユニットID> は units.json の id（momo, ume, kaki …）
//
// ・いまのデータは消さない。前の記録・予定を「足す」
// ・利用者は名前でそろえる（空白・「様」・全角半角のちがいは見ない）。
//   同じ名前の人がいれば、その人の記録として足す。いなければ、空いている枠に新しく入れる
// ・同じ記録は2回入らない（もう一度動かしても、ふえない）
// ・ゴミ箱に入っていた前の利用者・記録・予定は入れない
// ・書く前に、いまの kaigo.db を backups/kaigo-before-import-日付.db に残す
// ・サーバーを止めてから使う（動いているときは、やめる）。元のファイルは変えない
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const readline = require('readline');

process.removeAllListeners('warning'); // node:sqlite の「実験中」の注意を出さない
const { openDatabase } = require('../lib/sqlite-db');
const { UNIT: UNIT_SCHEMA } = require('../lib/schemas');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UNITS_FILE = process.env.UNITS_FILE || path.join(ROOT, 'units.json');
const PORT = Number(process.env.PORT) || 3000;
const SLOT_COUNT = Number(process.env.SLOTS) || 10;

const args = process.argv.slice(2);
const val = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : '');
const FROM = val('--from');
const UNIT = val('--unit');
const YES = args.includes('--yes');

const say = (s) => console.log('  ' + s);
const show = (f) => (path.relative(ROOT, f).startsWith('..') ? f : path.relative(ROOT, f));
function stop(msg) {
  console.log('  [!] ' + msg);
  process.exit(1);
}
const newId = () => crypto.randomBytes(8).toString('hex');
// 名前のくらべ方：全角・半角、空白、「様」のちがいは見ない
const norm = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '').replace(/様$/, '').toLowerCase();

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
function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(q, (a) => (rl.close(), resolve(a.trim().toLowerCase()))));
}

(async () => {
  if (!FROM || !UNIT) {
    console.log('  Cara pakai: node tools/import-json.js --from <folder data lama atau db.json> --unit <ID unit>');
    console.log('  Contoh (Windows):      node tools\\import-json.js --from E:\\data --unit momo');
    console.log('  Contoh (Raspberry Pi): node tools/import-json.js --from /media/usb/data --unit momo');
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
  if (!list.some((u) => u.id === UNIT)) stop(`Unit "${UNIT}" tidak ada di units.json. Pilihan: ${list.map((u) => u.id).join(', ')}`);

  // ---- 前のデータ ----
  const src = path.resolve(FROM);
  if (!fs.existsSync(src)) stop(`Tidak ditemukan: ${src}`);
  const jsonFile = fs.statSync(src).isDirectory() ? path.join(src, 'db.json') : src;
  if (!fs.existsSync(jsonFile)) {
    if (fs.existsSync(path.join(src, 'units'))) stop(`Ini folder data 8 unit. Tunjuk satu unit, contoh: --from ${path.join(src, 'units', UNIT)}`);
    stop(`db.json tidak ada di ${src}`);
  }
  let old;
  try {
    old = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  } catch {
    stop(`${jsonFile} rusak (bukan JSON yang benar). Coba file di folder backups/ (db-tanggal.json) dengan --from <file itu>.`);
  }
  if (!old || !Array.isArray(old.patients) || !Array.isArray(old.notes)) stop(`${jsonFile} bukan data catatan kaigo (tidak ada patients/notes).`);
  const uploadsFrom = path.join(path.dirname(jsonFile), 'uploads');

  if (await serverRunning()) stop(`Server masih jalan (port ${PORT}). Matikan dulu (Windows: tutup jendela server. Raspberry Pi: sudo systemctl stop kaigo-nikki).`);

  // ---- いまのユニットのデータ ----
  const dir = path.join(DATA_DIR, 'units', UNIT);
  const dbFile = path.join(dir, 'kaigo.db');
  const backupDir = path.join(dir, 'backups');
  const uploadDir = path.join(dir, 'uploads');
  if (fs.existsSync(path.join(dir, 'db.json')) && !fs.existsSync(dbFile)) stop(`Di ${dir} ada db.json yang belum dipindahkan. Jalankan server sekali dulu, lalu ulangi.`);
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  const existed = fs.existsSync(dbFile);
  const database = openDatabase({ file: dbFile, backupDir, label: `unit ${UNIT}`, schema: UNIT_SCHEMA, log: () => {} });
  const cur = database.data;
  cur.patients = cur.patients || [];
  cur.notes = cur.notes || [];
  cur.events = cur.events || [];

  // ---- 利用者を名前でそろえる ----
  const active = cur.patients.filter((p) => !p.deletedAt);
  const byName = new Map();
  for (const p of active) {
    const k = norm(p.name);
    byName.set(k, byName.has(k) ? 'many' : p);
  }
  const usedSlots = new Set(active.map((p) => p.slot));
  const freeSlots = [];
  for (let s = 1; s <= SLOT_COUNT; s++) if (!usedSlots.has(s)) freeSlots.push(s);
  const takenIds = new Set(cur.patients.map((p) => p.id));

  const idMap = new Map(); // 前の利用者ID → いまの利用者ID
  const matched = [];
  const added = [];
  const problems = [];
  for (const p of old.patients.filter((x) => !x.deletedAt)) {
    const same = byName.get(norm(p.name));
    if (same === 'many') {
      problems.push(`"${p.name}": di unit sekarang ada 2 orang atau lebih dengan nama ini, jadi tidak tahu yang mana.`);
      continue;
    }
    if (same) {
      idMap.set(p.id, same.id);
      matched.push(`${p.name} → No.${same.slot} ${same.name}`);
      continue;
    }
    // 新しく入れる：前と同じ枠が空いていればそこ、なければ空いている最初の枠
    const slot = freeSlots.includes(p.slot) ? p.slot : freeSlots[0];
    if (!slot) {
      problems.push(`"${p.name}": tidak ada slot kosong (maksimal ${SLOT_COUNT} orang). Kosongkan satu slot di unit dulu.`);
      continue;
    }
    freeSlots.splice(freeSlots.indexOf(slot), 1);
    const id = takenIds.has(p.id) ? newId() : p.id;
    takenIds.add(id);
    const np = { ...p, id, slot };
    delete np.deletedAt;
    delete np.formerSlot;
    idMap.set(p.id, id);
    added.push(np);
  }
  if (problems.length) {
    database.close();
    for (const m of problems) say('[!] ' + m);
    stop('Tidak ada yang diubah.');
  }

  // ---- 記録・予定（同じ ID がもうあれば足さない） ----
  const oldActiveIds = new Set(old.patients.filter((x) => !x.deletedAt).map((x) => x.id));
  const pick = (items, curItems) => {
    const have = new Set(curItems.map((x) => x.id));
    const out = [];
    let skipped = 0;
    for (const x of items || []) {
      if (x.deletedAt) continue; // ゴミ箱のものは入れない
      if (x.patientId && !oldActiveIds.has(x.patientId)) continue; // ゴミ箱の人の分
      if (have.has(x.id)) {
        skipped++;
        continue;
      }
      out.push({ ...x, patientId: x.patientId ? idMap.get(x.patientId) : x.patientId });
    }
    return { out, skipped };
  };
  const notes = pick(old.notes, cur.notes);
  const events = pick(old.events, cur.events);
  const media = new Set([...notes.out, ...events.out].flatMap((x) => (Array.isArray(x.media) ? x.media.map((m) => m && m.file) : [])).filter(Boolean));
  const missingMedia = [...media].filter((f) => !fs.existsSync(path.join(uploadsFrom, path.basename(f))));

  // ---- 何をするかを見せる ----
  say(`Data lama: ${jsonFile}`);
  say(`Ditambahkan ke unit "${UNIT}" (data sekarang tidak dihapus):`);
  say(`  penghuni yang namanya sama (catatannya digabung): ${matched.length}`);
  for (const m of matched) say(`    - ${m}`);
  say(`  penghuni baru (masuk ke slot kosong): ${added.length}`);
  for (const p of added) say(`    - No.${p.slot} ${p.name}`);
  say(`  catatan: ${notes.out.length}${notes.skipped ? ` (${notes.skipped} sudah ada, dilewati)` : ''}`);
  say(`  jadwal: ${events.out.length}${events.skipped ? ` (${events.skipped} sudah ada, dilewati)` : ''}`);
  say(`  foto/video: ${media.size - missingMedia.length}${missingMedia.length ? ` (${missingMedia.length} file tidak ditemukan di ${uploadsFrom})` : ''}`);
  if (!added.length && !notes.out.length && !events.out.length) {
    database.close();
    say('Tidak ada yang perlu ditambahkan.');
    return;
  }
  if (!YES) {
    const a = await ask('  Lanjutkan? (y/n): ');
    if (a !== 'y' && a !== 'yes') {
      database.close();
      say('Dibatalkan. Tidak ada yang diubah.');
      return;
    }
  }

  // ---- 書く前に、いまのデータを残す ----
  if (existed) {
    const day = new Date().toISOString().slice(0, 10);
    let target = path.join(backupDir, `kaigo-before-import-${day}.db`);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(backupDir, `kaigo-before-import-${day}-${i}.db`);
    database.db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    say(`Cadangan data sebelum ditambah: ${show(target)}`);
  }

  // ---- 写真・動画をコピーして、足して、保存 ----
  for (const f of media) {
    const name = path.basename(f);
    const from = path.join(uploadsFrom, name);
    const to = path.join(uploadDir, name);
    if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
  }
  cur.patients.push(...added);
  cur.notes.push(...notes.out);
  cur.events.push(...events.out);
  cur.version = (cur.version || 0) + 1;
  database.save(cur);
  database.close();
  say('Selesai. Sekarang jalankan server lagi (Windows: start.bat. Raspberry Pi: sudo systemctl start kaigo-nikki).');
})().catch((err) => stop(err.message));
