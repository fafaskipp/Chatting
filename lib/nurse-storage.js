'use strict';
// 看護師のページのデータの置き場所（SQLite: data/nurse/kaigo.db）
// ・tasks / memos / categories は lib/sqlite-db.js のしくみ（メモリ＋変わった行だけ保存）
// ・task_done（実施の記録）と audit_log（変更の記録）は、増えつづけるので直接 INSERT で書く
// ・前の版の看護ページ（cares / bowel の表があるもの）は、使わなくなったので
//   data/nurse/archive-old-page-<日付>/ に移して残す（消さない）
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('./sqlite-db');
const { NURSE, NURSE_VERSION } = require('./schemas');

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {}

function hasTable(file, name) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
  } catch {
    return false;
  } finally {
    try {
      if (db) db.close();
    } catch {}
  }
}

// 前の版の看護ページのデータを、別のフォルダに移す
function archiveOldPage(dir, log) {
  const dbFile = path.join(dir, 'kaigo.db');
  const oldSqlite = fs.existsSync(dbFile) && hasTable(dbFile, 'cares') && !hasTable(dbFile, 'tasks');
  const oldJson = fs.existsSync(path.join(dir, 'db.json'));
  if (!oldSqlite && !oldJson) return;
  const day = new Date().toISOString().slice(0, 10);
  let target = path.join(dir, `archive-old-page-${day}`);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `archive-old-page-${day}-${i}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('archive-old-page-')) continue;
    fs.renameSync(path.join(dir, name), path.join(target, name));
  }
  log(`  nurse: data halaman perawat versi lama dipindahkan ke ${target} (tidak dihapus).`);
}

function createNurseStorage({ dataDir, localDate, log = console.log }) {
  const dir = path.join(dataDir, 'nurse');
  fs.mkdirSync(dir, { recursive: true });
  archiveOldPage(dir, log);
  const uploadDir = path.join(dir, 'uploads');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(uploadDir, { recursive: true });

  const database = openDatabase({
    file: path.join(dir, 'kaigo.db'),
    backupDir,
    label: 'nurse',
    schema: NURSE,
    schemaVersion: NURSE_VERSION,
    rawTables: NURSE.rawTables,
    log,
  });
  const data = database.data;
  const sql = database.db;
  const st = {
    addDone: sql.prepare('INSERT INTO task_done (task_id, date, done_at, author, account) VALUES (?, ?, ?, ?, ?)'),
    doneOn: sql.prepare('SELECT * FROM task_done WHERE date = ? AND undone_at IS NULL ORDER BY id'),
    undo: sql.prepare('UPDATE task_done SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL'),
    doneById: sql.prepare('SELECT * FROM task_done WHERE id = ?'),
    addAudit: sql.prepare('INSERT INTO audit_log (at, account, author, action, entity, entity_id, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    delDone: sql.prepare('DELETE FROM task_done WHERE task_id = ?'),
    delAudit: sql.prepare('DELETE FROM audit_log WHERE entity = ? AND entity_id = ?'),
    countDone: sql.prepare('SELECT COUNT(*) AS n FROM task_done WHERE task_id = ? AND undone_at IS NULL'),
  };
  const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

  return {
    uploadDir,
    data,
    save() {
      database.save(data);
      try {
        database.dailyBackup(localDate());
      } catch (err) {
        log(`  [!] nurse: backup gagal: ${err.message}`);
      }
    },
    addDone: (r) => Number(st.addDone.run(r.taskId, r.date, r.doneAt, r.author, r.account).lastInsertRowid),
    doneOn: (date) => st.doneOn.all(date).map((r) => ({ ...r })),
    doneById: (id) => {
      const r = st.doneById.get(id);
      return r ? { ...r } : null;
    },
    undo: (id, at, by) => st.undo.run(at, by, id).changes > 0,
    addAudit: (r) => st.addAudit.run(r.at, r.account, r.author, r.action, r.entity, r.entityId, json(r.before), json(r.after)),
    doneCount: (taskId) => Number(st.countDone.get(taskId).n),
    // ケアマネジャーが退所者の記録を「すべて削除」したときだけ使う（実施の記録・変更の記録もいっしょに消す）
    forget(taskIds, memoIds) {
      for (const id of taskIds) {
        st.delDone.run(id);
        st.delAudit.run('task', id);
      }
      for (const id of memoIds) st.delAudit.run('memo', id);
    },
    close: () => database.close(),
  };
}

module.exports = { createNurseStorage };
