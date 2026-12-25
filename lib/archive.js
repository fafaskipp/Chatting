// 退所者の記録（data/archive/）— 退所した人の記録・予定・写真をユニットから移して、ケアマネジャーだけが見る
// ・退所：ユニットの枠は空きになり、ユニットからは見えなくなる（データは消さない）
// ・再入所／ユニット移動：記録ごと、えらんだユニットへ移す（移す前に自動でバックアップ）
// ・すべて削除：ケアマネジャーのゴミ箱へ。30日たち、しかもその月の月次報告ができてから完全に消す
'use strict';

const fs = require('fs');
const path = require('path');
const { openDatabase } = require('./sqlite-db');
const SCHEMAS = require('./schemas');

const KEEP_MOVE_BACKUPS = 40;
const z = (n) => String(n).padStart(2, '0');
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
};
const localMonth = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}`;
};
function fail(status, message, code, params) {
  return Object.assign(new Error(message), { status, code, params });
}
const fileSize = (f) => {
  try {
    return fs.statSync(f).size;
  } catch {
    return 0;
  }
};

// units: Map（id → unit：{ id, cfg, uploadDir, dir, database, store, saveDb }）
// reportExists(month)：その月の月次報告があるか（なければ完全には消さない）
function createArchive({ dataDir, units, nurse, nurseUploadDir, trashDays = 30, slotCount = 10, reportExists = () => false, log = console.log }) {
  const dir = path.join(dataDir, 'archive');
  const uploadDir = path.join(dir, 'uploads');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  const database = openDatabase({ file: path.join(dir, 'kaigo.db'), backupDir, label: 'archive', schema: SCHEMAS.UNIT, log });
  database.finishMigration();
  const adb = database.data;
  const save = () => database.save(adb);

  // ---------- 移す前のバックアップ（data/…/backups/move-日時-…db。新しい40個を残す） ----------
  function backupOne(db, bdir, name) {
    fs.mkdirSync(bdir, { recursive: true });
    const target = path.join(bdir, `move-${stamp()}-${name}.db`);
    if (!fs.existsSync(target)) db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(bdir).filter((f) => /^move-.*\.db$/.test(f)).sort();
    while (old.length > KEEP_MOVE_BACKUPS) fs.unlinkSync(path.join(bdir, old.shift()));
  }
  function backup(unitList, why) {
    backupOne(database.db, backupDir, why);
    for (const u of unitList) backupOne(u.database.db, path.join(u.dir, 'backups'), why);
  }

  const unitOf = (id) => {
    const u = units.get(String(id || ''));
    if (!u) throw fail(400, 'ユニットが見つかりません', 'unitNotFound');
    return u;
  };
  const unitName = (u) => u.store.db.settings.unitName || u.cfg.name;
  const activeIn = (u) => u.store.db.patients.filter((p) => !p.deletedAt);
  function checkSlot(u, slot) {
    const used = new Set(activeIn(u).map((p) => p.slot));
    if (!slot) {
      for (let i = 1; i <= slotCount; i++) if (!used.has(i)) return i;
      throw fail(400, `${unitName(u)}には空いている枠がありません`, 'noFreeSlot');
    }
    if (slot < 1 || slot > slotCount) throw fail(400, '枠の番号が正しくありません', 'badSlot');
    if (used.has(slot)) throw fail(400, `No.${slot} の枠はもう使われています`, 'slotTaken', { slot });
    return slot;
  }

  // ---------- 1人分を取り出す／入れる ----------
  const belongs = (pid) => (x) => x.patientId === pid || x.deletedWithPatient === pid;
  function takeOut(db, pid) {
    const p = db.patients.find((x) => x.id === pid);
    const notes = db.notes.filter(belongs(pid));
    const events = db.events.filter(belongs(pid));
    db.patients = db.patients.filter((x) => x.id !== pid);
    db.notes = db.notes.filter((x) => !belongs(pid)(x));
    db.events = db.events.filter((x) => !belongs(pid)(x));
    return { p, notes, events };
  }
  // 前の版の「削除（ゴミ箱）」でいっしょにゴミ箱へ入った記録は、もとにもどす（前から1件ずつ消していたものは消したまま）
  function untrash(list, pid) {
    for (const x of list) {
      if (x.deletedWithPatient !== pid) continue;
      if (!x.deletedBefore) delete x.deletedAt;
      delete x.deletedWithPatient;
      delete x.deletedBefore;
    }
  }
  const mediaFiles = (notes) => notes.flatMap((n) => (n.media || []).map((m) => m.file));
  function copyFiles(files, from, to) {
    for (const f of files) {
      const src = path.join(from, path.basename(f));
      const dst = path.join(to, path.basename(f));
      if (fs.existsSync(src) && !fs.existsSync(dst)) fs.copyFileSync(src, dst);
    }
  }
  function removeFiles(files, from) {
    for (const f of files) fs.unlink(path.join(from, path.basename(f)), () => {});
  }
  function put(db, b) {
    db.patients.push(b.p);
    db.notes.push(...b.notes);
    db.events.push(...b.events);
  }

  const archived = (pid) => {
    const p = adb.patients.find((x) => x.id === pid);
    if (!p) throw fail(404, '退所者が見つかりません', 'notFound');
    return p;
  };

  // ---------- 退所（ユニットの「⚙️ 管理」から） ----------
  function discharge(unitId, pid, me, at) {
    const u = unitOf(unitId);
    const p = u.store.db.patients.find((x) => x.id === pid && !x.deletedAt);
    if (!p) throw fail(404, '利用者が見つかりません', 'patientNotFound');
    if (adb.patients.some((x) => x.id === pid)) throw fail(409, 'この方はもう退所者の一覧にあります', 'alreadyArchived');
    backup([u], `taisho-${u.id}`);
    const b = takeOut(u.store.db, pid);
    untrash([...b.notes, ...b.events], pid);
    const when = at || new Date().toISOString();
    b.p = { ...b.p, fromUnit: u.id, fromSlot: b.p.slot, slot: null, dischargedAt: when, dischargedBy: me ? me.name : '', updatedAt: when };
    delete b.p.deletedAt;
    delete b.p.formerSlot;
    delete b.p.cmDeletedAt;
    const files = mediaFiles(b.notes);
    copyFiles(files, u.uploadDir, uploadDir);
    put(adb, b);
    save();
    u.saveDb();
    removeFiles(files, u.uploadDir);
    if (nurse) nurse.endForDischarge(u.id, pid);
    return { ok: true };
  }

  // ---------- 再入所（ケアマネジャー）：えらんだユニットの空き枠へ、記録ごと戻す ----------
  function readmit(pid, unitId, slot) {
    const p = archived(pid);
    if (p.cmDeletedAt) throw fail(400, 'ゴミ箱の中の人は再入所できません。先にゴミ箱から戻してください', 'inTrash');
    const u = unitOf(unitId || p.fromUnit);
    if (u.store.db.patients.some((x) => x.id === pid)) throw fail(409, 'このユニットに同じ人がいます', 'duplicate');
    const s = checkSlot(u, Number(slot) || 0);
    backup([u], `nyusho-${u.id}`);
    const b = takeOut(adb, pid);
    const from = b.p.fromUnit;
    const back = { ...b.p, slot: s, updatedAt: new Date().toISOString() };
    for (const k of ['fromUnit', 'fromSlot', 'dischargedAt', 'dischargedBy', 'cmDeletedAt', 'cmDeletedBy']) delete back[k];
    back.readmittedAt = new Date().toISOString();
    b.p = back;
    const files = mediaFiles(b.notes);
    copyFiles(files, uploadDir, u.uploadDir);
    put(u.store.db, b);
    u.saveDb();
    save();
    removeFiles(files, uploadDir);
    if (nurse) nurse.moveUnit(pid, from, u.id);
    return { ok: true, unit: u.id, slot: s };
  }

  // ---------- ユニット移動（ケアマネジャー）：入所中の人を、記録ごと別のユニットへ ----------
  function moveResident(fromId, pid, toId, slot) {
    const a = unitOf(fromId);
    const b = unitOf(toId);
    if (a === b) throw fail(400, '同じユニットです', 'sameUnit');
    const p = a.store.db.patients.find((x) => x.id === pid && !x.deletedAt);
    if (!p) throw fail(404, '利用者が見つかりません', 'patientNotFound');
    if (b.store.db.patients.some((x) => x.id === pid)) throw fail(409, '移動先に同じ人がいます', 'duplicate');
    const s = checkSlot(b, Number(slot) || 0);
    backup([a, b], `ido-${a.id}-${b.id}`);
    const bundle = takeOut(a.store.db, pid);
    bundle.p = { ...bundle.p, slot: s, updatedAt: new Date().toISOString(), movedAt: new Date().toISOString(), movedFrom: a.id };
    const files = mediaFiles(bundle.notes);
    copyFiles(files, a.uploadDir, b.uploadDir);
    put(b.store.db, bundle);
    b.saveDb();
    a.saveDb();
    removeFiles(files, a.uploadDir);
    if (nurse) nurse.moveUnit(pid, a.id, b.id);
    return { ok: true, unit: b.id, slot: s };
  }

  // ---------- 前の版のゴミ箱にいた人を、退所者へ（1回だけ） ----------
  function migrateOldTrash() {
    for (const u of units.values()) {
      const s = u.store.db.settings;
      if (s.archiveMigrated) continue;
      const hasNurse = (pid) => nurse && (nurse.recordsFor(u.id, pid).memos.length || nurse.recordsFor(u.id, pid).tasks.length);
      const list = u.store.db.patients.filter((p) => p.deletedAt && (u.store.db.notes.some(belongs(p.id)) || u.store.db.events.some(belongs(p.id)) || hasNurse(p.id)));
      if (list.length) backup([u], `ikou-${u.id}`);
      for (const p of list) {
        const b = takeOut(u.store.db, p.id);
        untrash([...b.notes, ...b.events], p.id);
        b.p = { ...b.p, fromUnit: u.id, fromSlot: b.p.formerSlot || null, slot: null, dischargedAt: b.p.deletedAt, dischargedBy: '前の版の削除から移行' };
        delete b.p.deletedAt;
        delete b.p.formerSlot;
        const files = mediaFiles(b.notes);
        copyFiles(files, u.uploadDir, uploadDir);
        put(adb, b);
        save();
        removeFiles(files, u.uploadDir);
        if (nurse) nurse.endForDischarge(u.id, p.id);
      }
      s.archiveMigrated = new Date().toISOString();
      u.saveDb();
      if (list.length) log(`  ${u.id}: ${list.length} orang di tempat sampah (versi lama) dipindahkan ke daftar 退所者 (care manager).`);
    }
  }

  // ---------- 一覧・中身 ----------
  const live = (list, pid) => list.filter((x) => x.patientId === pid && !x.deletedAt);
  const isVideo = (f) => /\.(mp4|mov|webm|m4v|3gp)$/i.test(f);
  function expiresAt(p) {
    return p.cmDeletedAt ? new Date(new Date(p.cmDeletedAt).getTime() + trashDays * 86400000).toISOString() : null;
  }
  function summaryOf(p) {
    const notes = adb.notes.filter((x) => x.patientId === p.id);
    const events = adb.events.filter((x) => x.patientId === p.id);
    const nr = nurse ? nurse.recordsFor(p.fromUnit, p.id) : { memos: [], tasks: [] };
    const nPhotos = nurse ? nurse.photosFor(p.fromUnit, p.id) : [];
    const files = mediaFiles(notes);
    const bytes =
      files.reduce((s, f) => s + fileSize(path.join(uploadDir, path.basename(f))), 0) +
      nPhotos.reduce((s, x) => s + fileSize(path.join(nurseUploadDir, path.basename(x.file))), 0) +
      Buffer.byteLength(JSON.stringify([p, notes, events, nr]));
    const u = units.get(p.fromUnit);
    return {
      id: p.id,
      name: p.name,
      kana: p.kana || '',
      room: p.room || '',
      fromUnit: p.fromUnit,
      fromUnitName: u ? unitName(u) : p.fromUnit,
      color: u ? u.cfg.color : '#888',
      fromSlot: p.fromSlot || null,
      dischargedAt: p.dischargedAt,
      dischargedBy: p.dischargedBy || '',
      createdAt: p.createdAt || null,
      notes: notes.filter((x) => !x.deletedAt).length,
      events: events.filter((x) => !x.deletedAt).length,
      nurseMemos: nr.memos.length,
      nurseTasks: nr.tasks.length,
      photos: files.filter((f) => !isVideo(f)).length + nPhotos.length,
      videos: files.filter(isVideo).length,
      bytes,
      cmDeletedAt: p.cmDeletedAt || null,
      expiresAt: expiresAt(p),
      waitingReport: p.cmDeletedAt ? !reportExists(localMonth(p.dischargedAt)) : false,
    };
  }
  function list() {
    return adb.patients.map(summaryOf).sort((a, b) => String(b.dischargedAt).localeCompare(String(a.dischargedAt)));
  }
  function detail(pid) {
    const p = archived(pid);
    const sort = (a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''));
    return {
      person: summaryOf(p),
      notes: live(adb.notes, pid).sort(sort),
      events: live(adb.events, pid).sort(sort),
      nurse: nurse ? nurse.recordsFor(p.fromUnit, pid) : { memos: [], tasks: [] },
    };
  }
  function gallery(pid) {
    const p = archived(pid);
    const out = [];
    for (const n of live(adb.notes, pid)) {
      for (const m of n.media || []) out.push({ file: m.file, src: 'unit', video: isVideo(m.file), date: n.date, time: n.time || '', category: n.category, size: fileSize(path.join(uploadDir, path.basename(m.file))) });
    }
    if (nurse) {
      for (const x of nurse.photosFor(p.fromUnit, pid)) {
        const [date, time] = String(x.at || '').split(' ');
        out.push({ file: x.file, src: 'nurse', video: isVideo(x.file), date: date || '', time: time || '', category: '看護', size: fileSize(path.join(nurseUploadDir, path.basename(x.file))) });
      }
    }
    return out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }

  // 写真・動画を消す（記録の文はそのまま。消した数は mediaRemoved に残るので、報告の数は変わらない）
  function deletePhotos(pid, files, all) {
    const p = archived(pid);
    const g = gallery(pid);
    const want = all ? g : g.filter((x) => (files || []).includes(x.file));
    const unitSet = new Set(want.filter((x) => x.src === 'unit').map((x) => x.file));
    const nurseSet = want.filter((x) => x.src === 'nurse').map((x) => x.file);
    let changed = false;
    for (const n of adb.notes.filter((x) => x.patientId === pid)) {
      const keep = (n.media || []).filter((m) => !unitSet.has(m.file));
      const gone = (n.media || []).length - keep.length;
      if (!gone) continue;
      n.media = keep;
      n.mediaRemoved = (n.mediaRemoved || 0) + gone;
      n.updatedAt = new Date().toISOString();
      changed = true;
    }
    if (changed) save();
    removeFiles([...unitSet], uploadDir);
    if (nurse && nurseSet.length) removeFiles(nurse.removePhotos(p.fromUnit, pid, nurseSet), nurseUploadDir);
    return { ok: true, removed: unitSet.size + nurseSet.length };
  }

  // ---------- ゴミ箱（ケアマネジャー） ----------
  function trash(pid, me) {
    const p = archived(pid);
    p.cmDeletedAt = new Date().toISOString();
    p.cmDeletedBy = me ? me.name : '';
    save();
    return { ok: true, expiresAt: expiresAt(p) };
  }
  function restore(pid) {
    const p = archived(pid);
    delete p.cmDeletedAt;
    delete p.cmDeletedBy;
    save();
    return { ok: true };
  }
  function purgeOne(p) {
    const b = takeOut(adb, p.id);
    save();
    removeFiles(mediaFiles(b.notes), uploadDir);
    if (nurse) removeFiles(nurse.forgetPerson(p.fromUnit, p.id), nurseUploadDir);
  }
  // 30日たって、しかも退所した月の月次報告があるときだけ完全に消す
  function purgeExpired() {
    const limit = new Date(Date.now() - trashDays * 86400000).toISOString();
    for (const p of adb.patients.filter((x) => x.cmDeletedAt && x.cmDeletedAt < limit)) {
      if (!reportExists(localMonth(p.dischargedAt))) continue;
      purgeOne(p);
      log(`  archive: data ${p.name} dihapus permanen (30 hari di tempat sampah care manager).`);
    }
    // ユニットで1件ずつ消して、ゴミ箱に入ったまま退所した記録も、30日で消す（ユニットと同じ）
    const old = adb.notes.filter((n) => n.deletedAt && n.deletedAt < limit);
    const oldEv = adb.events.filter((e) => e.deletedAt && e.deletedAt < limit);
    if (old.length || oldEv.length) {
      const ids = new Set([...old, ...oldEv].map((x) => x.id));
      adb.notes = adb.notes.filter((x) => !ids.has(x.id));
      adb.events = adb.events.filter((x) => !ids.has(x.id));
      save();
      removeFiles(mediaFiles(old), uploadDir);
    }
  }

  // ---------- 看護師のページ・報告から使う ----------
  const discharged = () =>
    adb.patients.map((p) => {
      const d = new Date(p.dischargedAt);
      return { id: p.id, unit: p.fromUnit, name: p.name, kana: p.kana || '', room: p.room || '', dischargedAt: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}` };
    });
  // 写真がこの退所者のものか（ファイルを出す前に確かめる）
  const ownsUnitFile = (file) => adb.notes.some((n) => (n.media || []).some((m) => m.file === file));
  const ownsNurseFile = (file) => Boolean(nurse) && adb.patients.some((p) => nurse.photosFor(p.fromUnit, p.id).some((x) => x.file === file));

  return {
    uploadDir,
    db: adb,
    database,
    discharge,
    readmit,
    moveResident,
    migrateOldTrash,
    list,
    detail,
    gallery,
    deletePhotos,
    trash,
    restore,
    purgeExpired,
    discharged,
    ownsUnitFile,
    ownsNurseFile,
    close: () => database.close(),
  };
}

module.exports = { createArchive };
