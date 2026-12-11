'use strict';
// 看護のページ（看護師・ケアマネジャー）のデータ — 全ユニット80人分を1か所に保存する
// ・処置：きず・褥瘡・点眼・経管栄養など、くり返す処置。毎日／○日ごと／曜日／必要時。1日に何回かも決められる
//   実施したら ✅ と、よくなった・同じ・わるくなった、ひとこと、写真を残す。治ったら「終了」で履歴へ
// ・排便：最後に便が出た日から「何日目」かを数え、その人の便秘時の指示から、その日の下剤などの対応を出す
// ・看護メモ：その人のことで看護師どうしが知っておくこと（病気・注意・いつもとちがう薬など）
// データは data/nurse/kaigo.db（SQLite。写真は data/nurse/uploads/）。ユニットの記録とは別に保存する
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('./sqlite-db');
const { NURSE } = require('./schemas');

const FREQS = ['daily', 'every', 'weekly', 'prn'];
const PROGRESS = ['', 'better', 'same', 'worse'];
const BOWEL_KINDS = ['stool', 'med'];
const AMOUNTS = ['', 'many', 'normal', 'few'];
// 便秘時の指示は人ごとにちがうので、1人ずつ登録する（登録のない人は日数だけ数える）
// ひな形は、1人ずつ入れるときの「よく使う形」。自動ではだれにも使われない
const MAX_TEMPLATES = 20;
const DEFAULT_LADDER = [
  { day: 2, text: '下剤（ラキソベロン）5滴' },
  { day: 3, text: '下剤（ラキソベロン）10滴' },
  { day: 4, text: 'レシカルボン坐薬' },
  { day: 5, text: '浣腸' },
];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const LOGS_ON_BOARD = 6; // 一覧に出す、処置ごとの最近の記録の数

function fail(status, message, code, params) {
  return Object.assign(new Error(message), { status, code, params });
}
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && new Date(parseDate(s)).toISOString().slice(0, 10) === s;
const dayDiff = (a, b) => Math.round((parseDate(a) - parseDate(b)) / 86400000); // a − b（日）
const weekday = (s) => new Date(parseDate(s)).getUTCDay();

// 「2: 下剤5滴」のような行の集まり → [{day, text}]（日の小さい順）
function cleanLadder(v) {
  const list = Array.isArray(v)
    ? v
    : String(v || '')
        .split(/\r?\n/)
        .map((line) => {
          const m = /^\s*(\d{1,2})\s*[:：日目]*\s*(.*)$/.exec(line);
          return m ? { day: Number(m[1]), text: m[2] } : null;
        });
  const out = [];
  for (const x of list) {
    if (!x) continue;
    const day = Number(x.day);
    const text = str(x.text, 80);
    if (!Number.isInteger(day) || day < 1 || day > 30 || !text) continue;
    if (out.some((o) => o.day === day)) continue;
    out.push({ day, text });
  }
  return out.sort((a, b) => a.day - b.day);
}

function createNurse({ dataDir, units, newId, localDate, log = console.log }) {
  const dir = path.join(dataDir, 'nurse');
  const uploadDir = path.join(dir, 'uploads');
  const dbFile = path.join(dir, 'db.json');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  // 前の版の db.json は、SQLite のファイルがまだないときに1回だけ取りこむ
  function readLegacy() {
    if (!fs.existsSync(dbFile)) return null;
    try {
      return JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    } catch {
      log('  [!] nurse: db.json rusak. Mencoba backup JSON terbaru...');
      for (const f of fs.readdirSync(backupDir).filter((x) => /^db-.*\.json$/.test(x)).sort().reverse()) {
        try {
          const data = JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8'));
          log(`      Data diambil dari backup ${f}.`);
          return data;
        } catch {}
      }
      return null;
    }
  }
  const database = openDatabase({
    file: path.join(dir, 'kaigo.db'),
    backupDir,
    label: 'nurse',
    schema: NURSE,
    legacy: readLegacy,
    legacyFiles: [dbFile],
    log,
  });
  const db = database.data;
  db.cares = db.cares || [];
  db.bowel = db.bowel || [];
  db.people = db.people || {}; // "ユニットID:利用者ID" → { memo, ladder, updatedAt, author }
  db.settings = db.settings || {};
  // 前の版の「施設で1つの指示」は、ひな形の1つにする（人には自動で使わない）
  if (!db.settings.templates) db.settings.templates = [{ name: '例（直して使う）', ladder: db.settings.ladder || DEFAULT_LADDER }];
  delete db.settings.ladder;
  db.version = db.version || 0;

  // 変わった行だけを SQLite に書く。1日1回バックアップ（直近30日分）
  function save() {
    db.version++;
    database.save(db);
    try {
      database.dailyBackup(localDate());
    } catch (err) {
      log(`  [!] nurse: backup gagal: ${err.message}`);
    }
  }
  // 起動時の形そろえと、db.json からの引っ越しを保存する
  database.save(db);
  database.finishMigration();

  const now = () => new Date().toISOString();
  const key = (unit, patientId) => `${unit}:${patientId}`;

  // その人が、今そのユニットにいるか（ユニットで削除された人には書けない）
  function person(unitId, patientId) {
    const u = units.get(String(unitId || ''));
    const p = u && u.store.db.patients.find((x) => x.id === patientId && !x.deletedAt);
    if (!p) throw fail(400, '利用者が見つかりません', 'patientNotFound');
    return { u, p };
  }

  function author(body) {
    const a = str(body.author, 30);
    if (!a) throw fail(400, '記入した人の名前を入れてください', 'authorRequired');
    return a;
  }

  function cleanDate(v, fallback) {
    const d = str(v, 10) || fallback;
    if (!isDate(d)) throw fail(400, '日付が正しくありません', 'dateInvalid');
    return d;
  }

  function cleanCare(body, old = {}) {
    const title = str(body.title, 60);
    if (!title) throw fail(400, '処置の名前を入れてください', 'careTitleRequired');
    const freq = FREQS.includes(body.freq) ? body.freq : 'daily';
    const every = Math.min(14, Math.max(2, Number(body.every) || 2));
    const days = [...new Set((Array.isArray(body.days) ? body.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (freq === 'weekly' && !days.length) throw fail(400, '曜日をえらんでください', 'careDaysRequired');
    const perDay = Math.min(6, Math.max(1, Number(body.perDay) || 1));
    const startDate = cleanDate(body.startDate, old.startDate || localDate());
    const reviewDate = str(body.reviewDate, 10);
    if (reviewDate && !isDate(reviewDate)) throw fail(400, '日付が正しくありません', 'dateInvalid');
    return { title, detail: str(body.detail, 2000), freq, every, days, perDay, startDate, reviewDate };
  }

  function cleanPhotos(list) {
    return (Array.isArray(list) ? list : [])
      .map((f) => str(f, 100).replace(/[\\/]/g, ''))
      .filter((f) => f && fs.existsSync(path.join(uploadDir, f)))
      .slice(0, 6);
  }

  // 今日やる日か
  function isDue(c, date) {
    if (c.endedAt || date < c.startDate) return false;
    if (c.freq === 'daily') return true;
    if (c.freq === 'every') return dayDiff(date, c.startDate) % c.every === 0;
    if (c.freq === 'weekly') return c.days.includes(weekday(date));
    return false; // 必要時
  }
  const doneOn = (c, date) => c.logs.filter((l) => l.date === date && l.done).length;

  function careView(c, date, allLogs) {
    const logs = [...c.logs].sort((a, b) => (b.date + (b.time || '') + b.at).localeCompare(a.date + (a.time || '') + a.at));
    const lastProgress = logs.find((l) => l.progress);
    return {
      id: c.id,
      title: c.title,
      detail: c.detail,
      freq: c.freq,
      every: c.every,
      days: c.days,
      perDay: c.perDay,
      startDate: c.startDate,
      reviewDate: c.reviewDate,
      reviewDue: Boolean(c.reviewDate && c.reviewDate <= date && !c.endedAt),
      createdBy: c.createdBy,
      createdAt: c.createdAt,
      endedAt: c.endedAt || null,
      endDate: c.endDate || null,
      endReason: c.endReason || '',
      endedBy: c.endedBy || '',
      due: isDue(c, date),
      done: doneOn(c, date),
      dayCount: dayDiff(date, c.startDate) + 1,
      lastProgress: lastProgress ? lastProgress.progress : '',
      logCount: logs.length,
      logs: allLogs ? logs : logs.slice(0, LOGS_ON_BOARD),
    };
  }

  // 排便：何日目か・今日の対応
  function bowelView(unitId, patientId, date) {
    const list = db.bowel.filter((b) => b.unit === unitId && b.patientId === patientId && b.date <= date);
    const stools = list.filter((b) => b.kind === 'stool').map((b) => b.date).sort();
    const last = stools.length ? stools[stools.length - 1] : null;
    const days = last ? dayDiff(date, last) : null;
    const own = db.people[key(unitId, patientId)];
    const ladder = own && own.ladder && own.ladder.length ? own.ladder : [];
    let action = null;
    if (days !== null) for (const step of ladder) if (step.day <= days) action = step;
    const today = list.filter((b) => b.date === date).sort((a, b) => (a.time || a.at).localeCompare(b.time || b.at));
    const recent = list.sort((a, b) => (b.date + (b.time || '') + b.at).localeCompare(a.date + (a.time || '') + a.at)).slice(0, 10);
    return {
      last,
      days,
      action,
      hasLadder: ladder.length > 0,
      ladder,
      todayStool: today.some((b) => b.kind === 'stool'),
      todayMed: today.some((b) => b.kind === 'med'),
      today,
      recent,
    };
  }

  // 全ユニットの利用者（ユニットの順、枠の順）
  function residents() {
    const out = [];
    for (const u of units.values()) {
      const unitName = u.store.db.settings.unitName || u.cfg.name;
      const list = u.store.db.patients.filter((p) => !p.deletedAt).sort((a, b) => a.slot - b.slot);
      for (const p of list) out.push({ u, p, unitName });
    }
    return out;
  }

  function residentView({ u, p, unitName }, date, full) {
    const cares = db.cares.filter((c) => c.unit === u.id && c.patientId === p.id);
    const active = cares.filter((c) => !c.endedAt).map((c) => careView(c, date, full));
    const bowel = bowelView(u.id, p.id, date);
    const own = db.people[key(u.id, p.id)] || {};
    // やること：今日の処置で、まだ回数が足りないもの ＋ 排便の対応（まだ下剤などを入れていない）
    const careTodo = active.filter((c) => c.due && c.done < c.perDay).length;
    // 指示のない人も、2日以上出ていなければ「指示を入れる」ために出す
    const bowelTodo = Boolean(!bowel.todayStool && !bowel.todayMed && (bowel.action || (!bowel.hasLadder && bowel.days !== null && bowel.days >= 2)));
    const view = {
      unit: u.id,
      unitName,
      color: u.cfg.color,
      patientId: p.id,
      slot: p.slot,
      name: p.name,
      kana: p.kana || '',
      room: p.room || '',
      unitMemo: p.memo || '',
      memo: own.memo || '',
      memoBy: own.author || '',
      memoAt: own.updatedAt || null,
      cares: active,
      bowel,
      todo: careTodo + (bowelTodo ? 1 : 0),
      careTodo,
      bowelTodo,
      dueCount: active.filter((c) => c.due).length,
    };
    if (full) {
      view.ended = cares
        .filter((c) => c.endedAt)
        .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
        .map((c) => careView(c, date, true));
      view.bowel.recent = db.bowel
        .filter((b) => b.unit === u.id && b.patientId === p.id)
        .sort((a, b) => (b.date + (b.time || '') + b.at).localeCompare(a.date + (a.time || '') + a.at))
        .slice(0, 60);
    }
    return view;
  }

  function board(date) {
    const list = residents().map((r) => residentView(r, date, false));
    return { date, version: db.version, templates: db.settings.templates, residents: list };
  }

  function findCare(id) {
    const c = db.cares.find((x) => x.id === id);
    if (!c) throw fail(404, '見つかりません', 'notFound');
    return c;
  }

  // ---------- API（/api/nurse/...） ----------
  function handle(method, parts, query, body, me) {
    // 看護のページは、看護師とケアマネジャーだけ
    if (!me || (me.role !== 'nurse' && me.role !== 'care')) throw fail(403, 'この操作はできません', 'staffOnly');
    const [, , resource, id, action, sub] = parts; // ['api','nurse', resource, id?, action?, sub?]
    const date = query.get('date') && isDate(query.get('date')) ? query.get('date') : localDate();

    if (resource === 'board' && method === 'GET') return board(date);

    if (resource === 'resident' && method === 'GET') {
      const { u, p } = person(id, action);
      return residentView({ u, p, unitName: u.store.db.settings.unitName || u.cfg.name }, date, true);
    }

    if (resource === 'cares') {
      if (method === 'POST' && !id) {
        const { u, p } = person(body.unit, body.patientId);
        const c = { id: newId(), unit: u.id, patientId: p.id, ...cleanCare(body), logs: [], createdBy: author(body), createdAt: now() };
        db.cares.push(c);
        save();
        return careView(c, date);
      }
      const c = findCare(id);
      if (method === 'PUT' && !action) {
        Object.assign(c, cleanCare(body, c), { updatedAt: now(), updatedBy: author(body) });
        save();
        return careView(c, date);
      }
      if (method === 'POST' && action === 'end') {
        const endedBy = author(body);
        const endDate = cleanDate(body.date, date);
        c.endedAt = now();
        c.endDate = endDate;
        c.endReason = ['healed', 'stopped', 'hospital', 'other'].includes(body.reason) ? body.reason : 'other';
        c.endNote = str(body.note, 500);
        c.endedBy = endedBy;
        save();
        return careView(c, date);
      }
      if (method === 'POST' && action === 'reopen') {
        delete c.endedAt;
        delete c.endDate;
        delete c.endReason;
        delete c.endNote;
        delete c.endedBy;
        save();
        return careView(c, date);
      }
      // まちがえて作った処置を消す（治った・やめたときは「終了」にする）
      if (method === 'DELETE' && !action) {
        db.cares = db.cares.filter((x) => x !== c);
        save();
        return { ok: true };
      }
      // 実施の記録
      if (action === 'logs') {
        if (method === 'POST' && !sub) {
          const time = str(body.time, 5);
          const l = {
            id: newId(),
            date: cleanDate(body.date, date),
            time: TIME_RE.test(time) ? time : '',
            done: body.done !== false,
            progress: PROGRESS.includes(body.progress) ? body.progress : '',
            text: str(body.text, 4000),
            photos: cleanPhotos(body.photos),
            author: author(body),
            at: now(),
          };
          if (!l.done && !l.text && !l.progress && !l.photos.length) throw fail(400, '内容を入れてください', 'contentRequired');
          c.logs.push(l);
          save();
          return careView(c, date);
        }
        const l = c.logs.find((x) => x.id === sub);
        if (!l) throw fail(404, '見つかりません', 'notFound');
        if (method === 'PUT') {
          author(body);
          if ('progress' in body) l.progress = PROGRESS.includes(body.progress) ? body.progress : '';
          if ('text' in body) l.text = str(body.text, 4000);
          if ('photos' in body) l.photos = cleanPhotos(body.photos);
          l.editedAt = now();
          save();
          return careView(c, date);
        }
        if (method === 'DELETE') {
          c.logs = c.logs.filter((x) => x !== l);
          save();
          return careView(c, date);
        }
      }
    }

    if (resource === 'bowel') {
      if (method === 'POST' && !id) {
        const { u, p } = person(body.unit, body.patientId);
        const kind = BOWEL_KINDS.includes(body.kind) ? body.kind : 'stool';
        const time = str(body.time, 5);
        const b = {
          id: newId(),
          unit: u.id,
          patientId: p.id,
          date: cleanDate(body.date, date),
          time: TIME_RE.test(time) ? time : '',
          kind,
          amount: kind === 'stool' && AMOUNTS.includes(body.amount) ? body.amount : '',
          text: str(body.text, 500),
          author: author(body),
          at: now(),
        };
        if (kind === 'med' && !b.text) throw fail(400, '内容を入れてください', 'contentRequired');
        db.bowel.push(b);
        save();
        return bowelView(u.id, p.id, date);
      }
      if (method === 'DELETE' && id) {
        const b = db.bowel.find((x) => x.id === id);
        if (!b) throw fail(404, '見つかりません', 'notFound');
        db.bowel = db.bowel.filter((x) => x !== b);
        save();
        return bowelView(b.unit, b.patientId, date);
      }
    }

    if (resource === 'people' && method === 'PUT') {
      const { u, p } = person(id, action);
      const k = key(u.id, p.id);
      const own = db.people[k] || {};
      if ('memo' in body) own.memo = str(body.memo, 4000);
      if ('ladder' in body) own.ladder = cleanLadder(body.ladder);
      own.author = author(body);
      own.updatedAt = now();
      db.people[k] = own;
      save();
      return { ok: true };
    }

    if (resource === 'settings' && method === 'PUT') {
      const templates = (Array.isArray(body.templates) ? body.templates : [])
        .map((x) => ({ name: str(x && x.name, 40), ladder: cleanLadder(x && x.ladder) }))
        .filter((x) => x.name && x.ladder.length)
        .slice(0, MAX_TEMPLATES);
      db.settings.templates = templates;
      save();
      return { templates };
    }

    throw fail(404, '見つかりません', 'notFound');
  }

  // 写真をえらんで「やめる」と残る、どこにも使われていない写真を1日たったら消す
  function housekeeping() {
    try {
      const used = new Set(db.cares.flatMap((c) => c.logs.flatMap((l) => l.photos || [])));
      const dayAgo = Date.now() - 86400000;
      for (const f of fs.readdirSync(uploadDir)) {
        if (used.has(f)) continue;
        const full = path.join(uploadDir, f);
        if (fs.statSync(full).mtimeMs < dayAgo) fs.unlinkSync(full);
      }
    } catch (err) {
      console.error(err);
    }
  }

  return { handle, housekeeping, uploadDir, close: database.close, get version() { return db.version; } };
}

module.exports = { createNurse, cleanLadder, DEFAULT_LADDER };
