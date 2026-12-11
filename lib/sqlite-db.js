// 介護日記 — SQLite のデータベース（Node.js 22.13 以上に入っている node:sqlite を使う。追加のインストール不要）
//
// 画面からの処理（lib/store.js・lib/nurse.js・lib/auth.js）はメモリ上のデータで動き、
// 保存のときに「変わった行だけ」をここで SQLite に書く（1回の保存＝1つのトランザクション）。
//
// データの形（schema）:
//   collections: { 名前: 列の定義 }  … id を持つものの配列 → 1件＝1行のテーブル
//   maps: [名前]                     … { キー: 値 } のオブジェクト → (key, value) のテーブル
//   それ以外の一番上の項目（version など）は meta テーブルに JSON で入れる
'use strict';

const fs = require('fs');
const path = require('path');

// node:sqlite は Node 22 では「試験的」と表示されるので、その1行だけ出さないようにする
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  const text = typeof warning === 'string' ? warning : warning && warning.message;
  if (/SQLite is an experimental feature/i.test(text || '')) return;
  return emitWarning.call(process, warning, ...args);
};
let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {}

const SCHEMA_VERSION = 1;
const SQL_TYPE = { text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT' };
const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

// 列の定義: [JS の名前, 列の名前, 型]  型: text / int / real / bool / json
// 定義にない項目は extra 列（JSON）に入るので、項目がふえてもデータは失われない。
// 値が null の項目は、読みもどしたときも null になる（項目がないのとは区別する）

function toRow(cols, obj) {
  const known = new Set(cols.map((c) => c[0]));
  const nulls = [];
  const row = cols.map(([key, , type]) => {
    const v = obj[key];
    if (v === undefined) return null;
    if (v === null) {
      nulls.push(key);
      return null;
    }
    if (type === 'bool') return v ? 1 : 0;
    if (type === 'json') return JSON.stringify(v);
    if (type === 'int' || type === 'real') return typeof v === 'number' && Number.isFinite(v) ? v : JSON.stringify(v);
    return typeof v === 'string' ? v : JSON.stringify(v);
  });
  // 型が合わない値（数字の列に文字など）は、そのまま extra に入れて失わない
  const extra = {};
  cols.forEach(([key, , type], i) => {
    const v = obj[key];
    if (v === undefined || v === null) return;
    const ok =
      type === 'json' ||
      (type === 'bool' && typeof v === 'boolean') ||
      ((type === 'int' || type === 'real') && typeof v === 'number' && Number.isFinite(v)) ||
      (type === 'text' && typeof v === 'string');
    if (!ok) {
      extra[key] = v;
      row[i] = null;
    }
  });
  for (const k of Object.keys(obj)) if (!known.has(k) && obj[k] !== undefined) extra[k] = obj[k];
  if (nulls.length) extra.__nulls = nulls;
  row.push(Object.keys(extra).length ? JSON.stringify(extra) : null);
  return row;
}

function fromRow(cols, row) {
  const obj = {};
  for (const [key, col, type] of cols) {
    const v = row[col];
    if (v === null || v === undefined) continue;
    if (type === 'bool') obj[key] = Boolean(v);
    else if (type === 'json') obj[key] = JSON.parse(v);
    else if (type === 'int' || type === 'real') obj[key] = Number(v);
    else obj[key] = v;
  }
  if (row.extra) {
    const extra = JSON.parse(row.extra);
    for (const k of extra.__nulls || []) obj[k] = null;
    delete extra.__nulls;
    Object.assign(obj, extra);
  }
  return obj;
}

function isHealthy(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const r = db.prepare('PRAGMA quick_check').get();
    return Boolean(r) && Object.values(r)[0] === 'ok';
  } catch {
    return false;
  } finally {
    try {
      if (db) db.close();
    } catch {}
  }
}

function moveAside(file, suffix) {
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + ext)) fs.renameSync(file + ext, file + suffix + ext);
  }
}

// opts: {
//   file, backupDir, backupPrefix ('kaigo'), keepBackups (30), label (ログに出す名前),
//   schema: { collections, maps, indexes: [SQL] },
//   legacy: () => データ | null   … SQLite のファイルがまだないときに1回だけ呼ぶ（前の版の JSON）
//   legacyFiles: [ファイル]        … 取りこみが終わったら .migrated-日付 に名前を変えるファイル
//   schemaVersion (1)              … テーブルの形の番号。前より大きいときは、変える前にバックアップを取る
//   rawTables: [SQL]               … 上の仕組みを使わず、直接 INSERT で書く表（記録が増えつづけるもの）
//   log
// }
function openDatabase(opts) {
  if (!DatabaseSync) throw Object.assign(new Error('node:sqlite tidak tersedia'), { code: 'NO_SQLITE' });
  const log = opts.log || console.log;
  const label = opts.label || path.basename(opts.file);
  const file = opts.file;
  const backupDir = opts.backupDir;
  const prefix = opts.backupPrefix || 'kaigo';
  const keep = opts.keepBackups || 30;
  const collections = (opts.schema && opts.schema.collections) || {};
  const maps = (opts.schema && opts.schema.maps) || [];
  const backupRe = new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.db$`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  // 壊れていたら、いちばん新しいバックアップから戻す（壊れたファイルは名前を変えて残す）
  if (fs.existsSync(file) && !isHealthy(file)) {
    const suffix = `.broken-${Date.now()}`;
    moveAside(file, suffix);
    log(`  [!] ${label}: database rusak dan disimpan sebagai ${path.basename(file)}${suffix}.`);
    const backups = fs.readdirSync(backupDir).filter((f) => backupRe.test(f)).sort().reverse();
    const good = backups.find((f) => isHealthy(path.join(backupDir, f)));
    if (good) {
      fs.copyFileSync(path.join(backupDir, good), file);
      log(`      Data dipulihkan dari backup ${good}.`);
    } else {
      log('      Tidak ada backup SQLite yang bisa dipakai.');
    }
  }

  const isNew = !fs.existsSync(file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = OFF;');
  const schemaVersion = opts.schemaVersion || SCHEMA_VERSION;

  // ---------- テーブルの形を変える前のバックアップ（前の番号より大きいとき） ----------
  if (!isNew) {
    let stored = 0;
    try {
      const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get();
      const r = hasMeta && db.prepare('SELECT "value" FROM meta WHERE "key" = \'__schema\'').get();
      stored = r ? Number(r.value) || 0 : 0;
    } catch {}
    if (stored < schemaVersion) {
      const day = new Date().toISOString().slice(0, 10);
      const target = path.join(backupDir, `${prefix}-before-v${schemaVersion}-${day}.db`);
      if (!fs.existsSync(target)) {
        db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
        log(`  ${label}: backup sebelum mengubah bentuk tabel (v${stored} → v${schemaVersion}): ${path.basename(target)}`);
      }
    }
  }

  // ---------- テーブル ----------
  const ddl = [];
  for (const [name, cols] of Object.entries(collections)) {
    const defs = cols.map(([, col, type]) => `${q(col)} ${SQL_TYPE[type]}${col === 'id' ? ' PRIMARY KEY' : ''}`);
    defs.push('"extra" TEXT');
    ddl.push(`CREATE TABLE IF NOT EXISTS ${q(name)} (${defs.join(', ')});`);
  }
  for (const name of maps) ddl.push(`CREATE TABLE IF NOT EXISTS ${q(name)} ("key" TEXT PRIMARY KEY, "value" TEXT);`);
  ddl.push('CREATE TABLE IF NOT EXISTS meta ("key" TEXT PRIMARY KEY, "value" TEXT);');
  for (const sql of opts.rawTables || []) ddl.push(sql);
  for (const idx of (opts.schema && opts.schema.indexes) || []) ddl.push(idx);
  db.exec(ddl.join('\n'));

  const st = { col: {}, map: {} };
  for (const [name, cols] of Object.entries(collections)) {
    const names = [...cols.map((c) => q(c[1])), '"extra"'];
    st.col[name] = {
      // ON CONFLICT … DO UPDATE で、直した行も元の順番（rowid）のまま残す
      put: db.prepare(
        `INSERT INTO ${q(name)} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) ` +
          `ON CONFLICT(id) DO UPDATE SET ${names.filter((n) => n !== '"id"').map((n) => `${n} = excluded.${n}`).join(', ')}`
      ),
      del: db.prepare(`DELETE FROM ${q(name)} WHERE id = ?`),
      all: db.prepare(`SELECT * FROM ${q(name)} ORDER BY rowid`),
    };
  }
  const kvStatements = (name) => ({
    put: db.prepare(`INSERT INTO ${q(name)} ("key", "value") VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"`),
    del: db.prepare(`DELETE FROM ${q(name)} WHERE "key" = ?`),
    all: db.prepare(`SELECT "key", "value" FROM ${q(name)} ORDER BY rowid`),
  });
  for (const name of maps) st.map[name] = kvStatements(name);
  st.meta = kvStatements('meta');
  const dataVersion = db.prepare('PRAGMA data_version');

  // 前回書いた内容（行ごとの JSON）。同じなら書かない
  let cache;
  function clearCache() {
    cache = { col: {}, map: {}, meta: new Map() };
    for (const name of Object.keys(collections)) cache.col[name] = new Map();
    for (const name of maps) cache.map[name] = new Map();
  }
  clearCache();

  function readAll() {
    clearCache();
    const data = {};
    for (const [key, value] of st.meta.all.all().map((r) => [r.key, r.value])) {
      if (key.startsWith('__')) continue; // __schema など、この仕組みの印
      data[key] = JSON.parse(value);
      cache.meta.set(key, value);
    }
    for (const [name, cols] of Object.entries(collections)) {
      data[name] = st.col[name].all.all().map((row) => fromRow(cols, row));
      for (const x of data[name]) cache.col[name].set(x.id, JSON.stringify(x));
    }
    for (const name of maps) {
      data[name] = {};
      for (const r of st.map[name].all.all()) {
        data[name][r.key] = JSON.parse(r.value);
        cache.map[name].set(r.key, r.value);
      }
    }
    lastDataVersion = currentDataVersion();
    return data;
  }

  // 変わった行だけを1回のトランザクションで書く（途中で電源が切れても、前の状態か新しい状態のどちらか）
  function save(data) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [name, cols] of Object.entries(collections)) {
        const seen = new Set();
        for (const x of Array.isArray(data[name]) ? data[name] : []) {
          if (!x || x.id === undefined || x.id === null) continue;
          const id = String(x.id);
          seen.add(id);
          const json = JSON.stringify(x);
          if (cache.col[name].get(id) === json) continue;
          st.col[name].put.run(...toRow(cols, x));
          cache.col[name].set(id, json);
        }
        for (const id of [...cache.col[name].keys()]) {
          if (seen.has(id)) continue;
          st.col[name].del.run(id);
          cache.col[name].delete(id);
        }
      }
      const syncKv = (stmts, map, obj) => {
        const seen = new Set();
        for (const [k, v] of Object.entries(obj)) {
          if (v === undefined) continue;
          seen.add(k);
          const json = JSON.stringify(v);
          if (map.get(k) === json) continue;
          stmts.put.run(k, json);
          map.set(k, json);
        }
        for (const k of [...map.keys()]) {
          if (seen.has(k)) continue;
          stmts.del.run(k);
          map.delete(k);
        }
      };
      for (const name of maps) syncKv(st.map[name], cache.map[name], data[name] && typeof data[name] === 'object' ? data[name] : {});
      const rest = {};
      for (const [k, v] of Object.entries(data)) if (!(k in collections) && !maps.includes(k)) rest[k] = v;
      syncKv(st.meta, cache.meta, rest);
      st.meta.put.run('__schema', String(schemaVersion));
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      clearCache(); // 次の保存で全部書き直せるように
      throw err;
    }
    lastDataVersion = currentDataVersion();
  }

  // ほかのプログラム（tools/reset-password.js など）が書きかえたか
  let lastDataVersion = 0;
  function currentDataVersion() {
    const r = dataVersion.get();
    return r ? Number(Object.values(r)[0]) : 0;
  }
  function changedOutside() {
    return currentDataVersion() !== lastDataVersion;
  }

  // ---------- はじめて SQLite で動かすとき：前の版の JSON を取りこむ ----------
  let data;
  let migrated = false;
  if (isNew && opts.legacy) {
    const legacy = opts.legacy();
    if (legacy) {
      log(`  ${label}: memindahkan data lama (JSON) ke database SQLite...`);
      data = legacy;
      migrated = true;
    }
  }
  if (!data) data = readAll();

  // 取りこんだ JSON は、保存が終わってから名前を変えて残す
  function finishMigration() {
    if (!migrated) return;
    migrated = false;
    const day = new Date().toISOString().slice(0, 10);
    for (const f of opts.legacyFiles || []) {
      if (!fs.existsSync(f)) continue;
      fs.renameSync(f, `${f}.migrated-${day}`);
    }
    log(`      ${label}: selesai. File JSON lama disimpan dengan akhiran .migrated-${day}.`);
  }

  // 1日1回のバックアップ（VACUUM INTO：動いている間でも、整った1ファイルとしてコピーできる）
  function dailyBackup(today) {
    const target = path.join(backupDir, `${prefix}-${today}.db`);
    if (fs.existsSync(target)) return false;
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(backupDir).filter((f) => backupRe.test(f)).sort().slice(0, -keep);
    for (const f of old) fs.unlinkSync(path.join(backupDir, f));
    return true;
  }

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {}
    try {
      db.close();
    } catch {}
  }

  function sizeBytes() {
    return ['', '-wal'].reduce((s, ext) => s + (fs.existsSync(file + ext) ? fs.statSync(file + ext).size : 0), 0);
  }

  return { file, data, save, readAll, changedOutside, finishMigration, dailyBackup, close, sizeBytes, db };
}

function sqliteVersion() {
  if (!DatabaseSync) return '';
  const db = new DatabaseSync(':memory:');
  const v = db.prepare('SELECT sqlite_version() AS v').get().v;
  db.close();
  return v;
}

// Node.js のバージョンが足りているか（node:sqlite は 22.13 から）
function nodeSupported() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return Boolean(DatabaseSync) && (major > 22 || (major === 22 && minor >= 13));
}

module.exports = { openDatabase, sqliteVersion, nodeSupported, toRow, fromRow };
