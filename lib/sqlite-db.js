// 介護日記 — SQLite のデータベース（Node.js 22.13 以上に入っている node:sqlite を使う。追加のインストール不要）
//
// 画面からの処理（lib/store.js）はメモリ上のデータで動き、変わった行だけをここで SQLite に書き込む。
// ファイル: data/kaigo.db（＋ 動いている間は kaigo.db-wal / kaigo.db-shm）
// バックアップ: data/backups/kaigo-YYYY-MM-DD.db（1日1回、直近30日分）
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
let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  DatabaseSync = null;
}

const SCHEMA_VERSION = 1;

// [JS の名前, 列の名前, 型, opt]  型: text / int / bool / json
// opt = 値がないときは項目そのものを持たない（store.js が delete で消す項目）
const TABLES = {
  patients: [
    ['id', 'id', 'text'],
    ['slot', 'slot', 'int'],
    ['name', 'name', 'text'],
    ['kana', 'kana', 'text'],
    ['room', 'room', 'text'],
    ['memo', 'memo', 'text'],
    ['createdAt', 'created_at', 'text'],
    ['updatedAt', 'updated_at', 'text', true],
    ['deletedAt', 'deleted_at', 'text', true],
    ['formerSlot', 'former_slot', 'int', true],
  ],
  notes: [
    ['id', 'id', 'text'],
    ['date', 'date', 'text'],
    ['time', 'time', 'text'],
    ['patientId', 'patient_id', 'text'],
    ['category', 'category', 'text'],
    ['important', 'important', 'bool'],
    ['author', 'author', 'text'],
    ['text', 'text', 'text'],
    ['media', 'media', 'json'],
    ['createdAt', 'created_at', 'text'],
    ['updatedAt', 'updated_at', 'text', true],
    ['deletedAt', 'deleted_at', 'text', true],
    ['deletedWithPatient', 'deleted_with_patient', 'text', true],
    ['deletedBefore', 'deleted_before', 'bool', true],
    ['tr', 'tr', 'json', true],
    ['trState', 'tr_state', 'text', true],
  ],
  events: [
    ['id', 'id', 'text'],
    ['date', 'date', 'text'],
    ['time', 'time', 'text'],
    ['title', 'title', 'text'],
    ['patientId', 'patient_id', 'text'],
    ['repeat', 'repeat', 'text'],
    ['until', 'until', 'text'],
    ['memo', 'memo', 'text'],
    ['createdAt', 'created_at', 'text'],
    ['updatedAt', 'updated_at', 'text', true],
    ['deletedAt', 'deleted_at', 'text', true],
    ['deletedWithPatient', 'deleted_with_patient', 'text', true],
    ['deletedBefore', 'deleted_before', 'bool', true],
    ['tr', 'tr', 'json', true],
    ['trState', 'tr_state', 'text', true],
  ],
};
const SQL_TYPE = { text: 'TEXT', int: 'INTEGER', bool: 'INTEGER', json: 'TEXT' };

const q = (name) => `"${name}"`;

function schemaSql() {
  const tables = Object.entries(TABLES).map(([table, cols]) => {
    const defs = cols.map(([, col, type]) => `${q(col)} ${SQL_TYPE[type]}${col === 'id' ? ' PRIMARY KEY' : ''}`);
    defs.push('"extra" TEXT'); // 将来ふえた項目（JSON）
    return `CREATE TABLE IF NOT EXISTS ${table} (${defs.join(', ')});`;
  });
  return [
    ...tables,
    'CREATE TABLE IF NOT EXISTS settings ("key" TEXT PRIMARY KEY, "value" TEXT);',
    'CREATE TABLE IF NOT EXISTS meta ("key" TEXT PRIMARY KEY, "value" TEXT);',
    'CREATE INDEX IF NOT EXISTS notes_date ON notes(date);',
    'CREATE INDEX IF NOT EXISTS notes_patient ON notes(patient_id, date);',
    'CREATE INDEX IF NOT EXISTS events_date ON events(date);',
  ].join('\n');
}

function toRow(cols, obj) {
  const known = new Set(cols.map((c) => c[0]));
  const row = cols.map(([key, , type]) => {
    const v = obj[key];
    if (v === undefined || v === null) return null;
    if (type === 'bool') return v ? 1 : 0;
    if (type === 'json') return JSON.stringify(v);
    if (type === 'int') return Number.isFinite(Number(v)) ? Number(v) : null;
    return String(v);
  });
  const extra = {};
  for (const k of Object.keys(obj)) if (!known.has(k) && obj[k] !== undefined) extra[k] = obj[k];
  row.push(Object.keys(extra).length ? JSON.stringify(extra) : null);
  return row;
}

function fromRow(cols, row) {
  const obj = {};
  for (const [key, col, type, opt] of cols) {
    const v = row[col];
    if (v === null || v === undefined) {
      if (!opt) obj[key] = null;
      continue;
    }
    if (type === 'bool') obj[key] = Boolean(v);
    else if (type === 'json') obj[key] = JSON.parse(v);
    else if (type === 'int') obj[key] = Number(v);
    else obj[key] = v;
  }
  if (row.extra) Object.assign(obj, JSON.parse(row.extra));
  return obj;
}

function isHealthy(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const r = db.prepare('PRAGMA quick_check').get();
    return r && Object.values(r)[0] === 'ok';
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

// opts: { dataDir, backupDir, keepBackups, log }
function openDatabase(opts) {
  if (!DatabaseSync) {
    const err = new Error('node:sqlite tidak tersedia');
    err.code = 'NO_SQLITE';
    throw err;
  }
  const log = opts.log || console.log;
  const file = path.join(opts.dataDir, 'kaigo.db');
  const jsonFile = path.join(opts.dataDir, 'db.json');
  const backupDir = opts.backupDir;
  const keep = opts.keepBackups || 30;
  fs.mkdirSync(backupDir, { recursive: true });

  // 壊れていたら、いちばん新しいバックアップから戻す（壊れたファイルは名前を変えて残す）
  if (fs.existsSync(file) && !isHealthy(file)) {
    const suffix = `.broken-${Date.now()}`;
    moveAside(file, suffix);
    log(`  [!] kaigo.db rusak dan disimpan sebagai kaigo.db${suffix}.`);
    const backups = fs.readdirSync(backupDir).filter((f) => /^kaigo-.*\.db$/.test(f)).sort().reverse();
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
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
  db.exec(schemaSql());

  const stmts = {};
  for (const [table, cols] of Object.entries(TABLES)) {
    const names = [...cols.map((c) => q(c[1])), '"extra"'];
    stmts[table] = {
      upsert: db.prepare(`INSERT OR REPLACE INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`),
      remove: db.prepare(`DELETE FROM ${table} WHERE id = ?`),
      all: db.prepare(`SELECT * FROM ${table}`),
    };
  }
  const setKey = (table) => db.prepare(`INSERT OR REPLACE INTO ${table} ("key", "value") VALUES (?, ?)`);
  const putSetting = setKey('settings');
  const putMeta = setKey('meta');
  const getMeta = db.prepare('SELECT "value" FROM meta WHERE "key" = ?');

  // 前回書いた内容（行ごとの JSON）。同じなら書かない
  const cache = { patients: new Map(), notes: new Map(), events: new Map() };
  let settingsCache = '';
  let versionCache = -1;

  function readAll() {
    const data = {};
    for (const [table, cols] of Object.entries(TABLES)) {
      data[table] = stmts[table].all.all().map((row) => fromRow(cols, row));
      for (const x of data[table]) cache[table].set(x.id, JSON.stringify(x));
    }
    const settings = {};
    for (const r of db.prepare('SELECT "key", "value" FROM settings').all()) settings[r.key] = JSON.parse(r.value);
    data.settings = settings;
    settingsCache = JSON.stringify(settings);
    const v = getMeta.get('version');
    data.version = v ? Number(v.value) : 0;
    versionCache = data.version;
    return data;
  }

  // 変わった行だけを1回のトランザクションで書く（途中で電源が切れても、前の状態か新しい状態のどちらか）
  function save(data) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [table, cols] of Object.entries(TABLES)) {
        const seen = new Set();
        for (const x of data[table] || []) {
          seen.add(x.id);
          const json = JSON.stringify(x);
          if (cache[table].get(x.id) === json) continue;
          stmts[table].upsert.run(...toRow(cols, x));
          cache[table].set(x.id, json);
        }
        for (const id of [...cache[table].keys()]) {
          if (seen.has(id)) continue;
          stmts[table].remove.run(id);
          cache[table].delete(id);
        }
      }
      const settings = JSON.stringify(data.settings || {});
      if (settings !== settingsCache) {
        for (const [k, v] of Object.entries(data.settings || {})) putSetting.run(k, JSON.stringify(v));
        settingsCache = settings;
      }
      if ((data.version || 0) !== versionCache) {
        putMeta.run('version', String(data.version || 0));
        versionCache = data.version || 0;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      // 次の保存で全部書き直せるように、覚えている内容を捨てる
      for (const m of Object.values(cache)) m.clear();
      settingsCache = '';
      versionCache = -1;
      throw err;
    }
  }

  // ---------- はじめて SQLite で動かすとき：前の db.json を取りこむ ----------
  let migratedFrom = null;
  if (isNew && opts.legacyJson) {
    const legacy = opts.legacyJson();
    if (legacy) {
      migratedFrom = legacy;
      log('  Memindahkan data lama (db.json) ke database SQLite (kaigo.db)...');
    }
  }
  putMeta.run('schema', String(SCHEMA_VERSION));

  const data = migratedFrom || readAll();

  function finishMigration() {
    if (!migratedFrom || !fs.existsSync(jsonFile)) return;
    const target = `${jsonFile}.migrated-${new Date().toISOString().slice(0, 10)}`;
    fs.renameSync(jsonFile, target);
    log(`      Selesai. File lama disimpan sebagai ${path.basename(target)} (boleh dihapus kalau semua sudah aman).`);
  }

  // 1日1回のバックアップ（VACUUM INTO：動いている間でも、整った1ファイルとしてコピーできる）
  function dailyBackup(today) {
    const target = path.join(backupDir, `kaigo-${today}.db`);
    if (fs.existsSync(target)) return false;
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(backupDir).filter((f) => /^kaigo-.*\.db$/.test(f)).sort().slice(0, -keep);
    for (const f of old) fs.unlinkSync(path.join(backupDir, f));
    return true;
  }

  function close() {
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

  return { file, data, save, finishMigration, dailyBackup, close, sizeBytes, sqliteVersion: db.prepare('SELECT sqlite_version() AS v').get().v };
}

module.exports = { openDatabase, TABLES, hasSqlite: () => Boolean(DatabaseSync) };
