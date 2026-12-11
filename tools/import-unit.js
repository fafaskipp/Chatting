// 前の版（ユニットごとに別サーバー）のデータを、この版のユニットに取りこむ
//   node tools/import-unit.js <前の data フォルダ> <ユニットID> [--force]
// 例）node tools/import-unit.js D:\kaigo-old\data ume
// ・前の data フォルダの中のデータ（kaigo.db または db.json）と uploads を、data/units/<ユニットID>/ に入れます
//   （元のフォルダは変えません）。次にサーバーを起動したとき、そのユニットの SQLite に取りこまれます
// ・そのユニットにすでに記録があるときは、まちがい防止のため止まります（--force で上書き。前のデータは名前を変えて残す）
// ・サーバーを止めてから実行してください
const fs = require('fs');
const path = require('path');
const { nodeSupported } = require('../lib/sqlite-db');

const [src, id, flag] = process.argv.slice(2);
const root = path.join(__dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const units = JSON.parse(fs.readFileSync(process.env.UNITS_FILE || path.join(root, 'units.json'), 'utf8'));

if (!src || !id) {
  console.log('使い方: node tools/import-unit.js <前の data フォルダ> <ユニットID> [--force]');
  console.log('ユニットID: ' + units.map((u) => `${u.id}（${u.name}）`).join('、'));
  process.exit(1);
}
if (!units.some((u) => u.id === id)) {
  console.log(`✗ ユニットID「${id}」は units.json にありません。使えるID: ${units.map((u) => u.id).join(', ')}`);
  process.exit(1);
}
if (!nodeSupported()) {
  console.log(`✗ Node.js ${process.versions.node} は古すぎます。22.13 以上を入れてください。`);
  process.exit(1);
}
const { DatabaseSync } = require('node:sqlite');

// 前の版の SQLite（1ユニット版の kaigo.db）を、db.json と同じ形に読む
function readSqlite(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  const camel = (s) => s.replace(/_([a-z])/g, (m, c) => c.toUpperCase());
  const JSON_COLS = new Set(['media', 'tr']);
  const BOOL_COLS = new Set(['important', 'deleted_before']);
  const table = (name) => {
    try {
      return db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all();
    } catch {
      return [];
    }
  };
  const rows = (name, keepNull) =>
    table(name).map((r) => {
      const o = {};
      for (const [col, v] of Object.entries(r)) {
        if (col === 'extra') continue;
        if (v === null) {
          if (keepNull.includes(col)) o[camel(col)] = null;
          continue;
        }
        o[camel(col)] = JSON_COLS.has(col) ? JSON.parse(v) : BOOL_COLS.has(col) ? Boolean(v) : v;
      }
      if (r.extra) {
        const extra = JSON.parse(r.extra);
        for (const k of extra.__nulls || []) o[k] = null;
        delete extra.__nulls;
        Object.assign(o, extra);
      }
      return o;
    });
  const out = {
    patients: rows('patients', ['slot']),
    notes: rows('notes', ['patient_id']),
    events: rows('events', ['patient_id']),
    settings: {},
  };
  for (const r of table('settings')) out.settings[r.key] = JSON.parse(r.value);
  for (const r of table('meta')) if (!r.key.startsWith('__') && r.key !== 'schema') out[r.key] = r.key === 'version' ? Number(r.value) : JSON.parse(r.value);
  db.close();
  return out;
}

function countRows(file) {
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    const n = (t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
    const r = { notes: n('notes'), patients: n('patients') };
    db.close();
    return r;
  } catch {
    return { notes: 0, patients: 0 };
  }
}

// ---------- 読む ----------
let data;
const srcSqlite = path.join(src, 'kaigo.db');
const srcJson = path.join(src, 'db.json');
if (fs.existsSync(srcSqlite)) {
  try {
    data = readSqlite(srcSqlite);
  } catch (e) {
    console.log(`✗ ${srcSqlite} を読めませんでした（${e.message}）。backups フォルダの kaigo-日付.db を kaigo.db にコピーしてから、もう一度やってください。`);
    process.exit(1);
  }
} else if (fs.existsSync(srcJson)) {
  try {
    data = JSON.parse(fs.readFileSync(srcJson, 'utf8'));
  } catch {
    console.log('✗ db.json が壊れています。backups フォルダの db-日付.json を db.json にコピーしてから、もう一度やってください。');
    process.exit(1);
  }
} else {
  console.log(`✗ ${src} に kaigo.db も db.json も見つかりません。前の版の data フォルダを指定してください。`);
  process.exit(1);
}

// ---------- 入れる ----------
const dest = path.join(dataDir, 'units', id);
const destSqlite = path.join(dest, 'kaigo.db');
const destJson = path.join(dest, 'db.json');
if (fs.existsSync(destSqlite + '-wal')) {
  console.log('✗ サーバーが動いているようです（kaigo.db-wal があります）。サーバーを止めてから、もう一度やってください。');
  process.exit(1);
}
if (fs.existsSync(destSqlite)) {
  const cur = countRows(destSqlite);
  if ((cur.notes || cur.patients) && flag !== '--force') {
    console.log(`✗ ユニット「${id}」には、もう記録があります（記録 ${cur.notes} 件）。上書きするときは最後に --force をつけてください。`);
    process.exit(1);
  }
  const keep = path.join(dest, `kaigo.before-import-${Date.now()}.db`);
  fs.renameSync(destSqlite, keep);
  if (fs.existsSync(destSqlite + '-shm')) fs.rmSync(destSqlite + '-shm');
  console.log(`  前のデータは ${path.basename(keep)} として残しました。`);
}
fs.mkdirSync(path.join(dest, 'uploads'), { recursive: true });
if (fs.existsSync(destJson)) fs.copyFileSync(destJson, path.join(dest, `db.before-import-${Date.now()}.json`));
// サーバーは、kaigo.db がなく db.json があるとき、起動時に SQLite へ取りこむ
fs.writeFileSync(destJson, JSON.stringify(data));
let files = 0;
const srcUploads = path.join(src, 'uploads');
if (fs.existsSync(srcUploads)) {
  for (const f of fs.readdirSync(srcUploads)) {
    fs.copyFileSync(path.join(srcUploads, f), path.join(dest, 'uploads', f));
    files++;
  }
}
console.log(`✓ 取りこみました → ${dest}`);
console.log(`  利用者 ${(data.patients || []).length} 人 / 記録 ${(data.notes || []).length} 件 / 予定 ${(data.events || []).length} 件 / 写真・動画 ${files} 個`);
console.log('  サーバーを起動すると、このユニットの SQLite に取りこまれ、見られるようになります。');
