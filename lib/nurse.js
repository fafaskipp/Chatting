'use strict';
// 看護師のページ（看護師アカウントだけ）— チェックリスト・メモ・履歴
// ・作業：1人ずつ。分類（処置・薬・排便・その他＋追加）、時間（朝・昼・夕・時間指定・就寝前）、
//   くり返し（毎日＝終了まで／今日のみ／3日間／1週間）。実施済みの印は日ごと（次の日は未実施にもどる）
//   期間が終わった作業は自動で履歴へ（期間終了）。治癒・中止で終えたものも履歴へ。消さない
// ・メモ：種類（転倒・皮膚・体調・お風呂・その他＋追加）と文と写真。直せるが、消せない
// ・変更はすべて audit_log に、だれが・いつ・前と後を残す
// ・保存の場所は storage（lib/nurse-storage.js が SQLite、デモはメモリ）。このファイルは保存の方法を知らない
// ・ここは「看護師どうしの覚え書き」。正式な排便・服薬の記録は、ここには持たない

const SLOTS = ['asa', 'hiru', 'yu', 'time', 'neru'];
const REPEATS = { daily: 0, today: 1, '3d': 3, '1w': 7 }; // 日数（daily は終了まで）
const END_REASONS = ['healed', 'stopped'];
const DEFAULT_CATEGORIES = { task: ['処置', '薬', '排便', 'その他'], memo: ['転倒', '皮膚', '体調', 'お風呂', 'その他'] };
const DEFAULT_CONFIG = {
  // 記入者の名前を消す時刻（この時刻をこえたら、もう一度入れる）
  authorResetTimes: ['07:00', '20:00'],
  // 時間の枠と、その締め切り（これをすぎて未実施だと、赤い枠）
  slots: {
    asa: { label: '朝', deadline: '10:00' },
    hiru: { label: '昼', deadline: '13:00' },
    yu: { label: '夕', deadline: '18:00' },
    neru: { label: '就寝前', deadline: '21:00' },
  },
};
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PHOTOS = 300; // 1つの作業・メモの写真の上限（きずの写真は、毎日何枚もとるため）

function fail(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}
const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
// 分類の名前のくらべ方（全角・半角、前後の空白、大文字・小文字をそろえる）
const normName = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const sameName = (a, b) => normName(a).toLowerCase() === normName(b).toLowerCase();
const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

// 設定（nurse.json）を、足りないところははじめの値で埋めてそろえる
function cleanConfig(raw) {
  const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  if (!raw || typeof raw !== 'object') return cfg;
  if (Array.isArray(raw.authorResetTimes)) {
    const times = [...new Set(raw.authorResetTimes.filter((x) => HM_RE.test(x)))].sort();
    cfg.authorResetTimes = times;
  }
  if (raw.slots && typeof raw.slots === 'object') {
    for (const k of Object.keys(cfg.slots)) {
      const s = raw.slots[k];
      if (!s || typeof s !== 'object') continue;
      if (typeof s.label === 'string' && s.label.trim()) cfg.slots[k].label = s.label.trim().slice(0, 10);
      if (HM_RE.test(s.deadline)) cfg.slots[k].deadline = s.deadline;
    }
  }
  return cfg;
}

// units: Map（ユニットID → { id, cfg:{name,color}, store:{db:{patients}} }）
// clock: () => Date（ためしで時刻を変えられるように）
// discharged: () => [{ id, unit, name, kana, room, dischargedAt }]（退所して、記録がケアマネジャーに移った人）
function createNurse({ storage, units, newId, config, clock = () => new Date(), photoExists = () => true, discharged = () => [] }) {
  const cfg = cleanConfig(config);
  const db = storage.data;
  db.tasks = db.tasks || [];
  db.memos = db.memos || [];
  db.categories = db.categories || [];
  db.settings = db.settings || {};
  db.version = db.version || 0;

  const z = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = clock();
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  };
  const hm = () => {
    const d = clock();
    return `${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  const now = () => `${today()} ${hm()}`;

  function save() {
    db.version++;
    storage.save();
  }
  function audit(me, author, action, entity, entityId, before, after) {
    storage.addAudit({ at: now(), account: me ? me.id : 'system', author: author || '', action, entity, entityId, before, after });
  }

  // はじめての起動：分類とメモの種類のはじめの形
  let seeded = false;
  for (const [kind, names] of Object.entries(DEFAULT_CATEGORIES)) {
    if (db.categories.some((c) => c.kind === kind)) continue;
    names.forEach((name, i) => db.categories.push({ id: newId(), kind, name, sort: i, createdAt: now(), createdBy: '' }));
    seeded = true;
  }
  if (seeded) save();

  // ---------- 利用者 ----------
  function unitList() {
    return [...units.values()].map((u) => ({ id: u.id, name: u.store.db.settings.unitName || u.cfg.name, color: u.cfg.color }));
  }
  const isDischarged = (unitId, patientId) => discharged().some((d) => d.unit === unitId && d.id === patientId);
  function findPerson(unitId, patientId, allowLeft) {
    if (isDischarged(String(unitId || ''), patientId)) throw fail(403, 'この方は退所しました。記録はケアマネジャーだけが見られます', 'discharged');
    const u = units.get(String(unitId || ''));
    const p = u && u.store.db.patients.find((x) => x.id === patientId && (allowLeft || !x.deletedAt));
    if (!p) throw fail(400, '利用者が見つかりません', 'patientNotFound');
    return { u, p };
  }
  const personView = (u, p) => ({
    unit: u.id,
    patientId: p.id,
    name: p.name,
    kana: p.kana || '',
    room: p.room || '',
    slot: p.slot,
    left: Boolean(p.deletedAt),
  });
  function residents(includeLeft) {
    const out = [];
    for (const u of units.values()) {
      const list = u.store.db.patients.filter((p) => includeLeft || !p.deletedAt).sort((a, b) => a.slot - b.slot);
      for (const p of list) out.push(personView(u, p));
    }
    // 退所した人：名前と「記録はケアマネジャーへ」の知らせだけ（中身は出さない）
    if (includeLeft) {
      for (const d of discharged()) {
        if (!units.has(d.unit)) continue;
        out.push({ unit: d.unit, patientId: d.id, name: d.name, kana: d.kana || '', room: d.room || '', slot: 999, left: true, discharged: true, dischargedAt: d.dischargedAt });
      }
    }
    return out;
  }
  const order = () => {
    const m = new Map();
    residents(true).forEach((r, i) => m.set(`${r.unit}:${r.patientId}`, i));
    return m;
  };

  // ---------- 分類 ----------
  const categories = (kind) =>
    db.categories
      .filter((c) => c.kind === kind && !c.deletedAt)
      .sort((a, b) => a.sort - b.sort)
      .map((c) => c.name);
  function checkCategory(kind, name) {
    const found = db.categories.find((c) => c.kind === kind && !c.deletedAt && sameName(c.name, name));
    if (!found) throw fail(400, kind === 'task' ? '分類をえらんでください' : 'メモの種類をえらんでください', 'categoryRequired');
    return found.name;
  }

  // ---------- 入力のチェック ----------
  function author(body) {
    const a = str(body.author, 30);
    if (!a) throw fail(400, '記入者の名前を入れてください', 'authorRequired');
    return a;
  }
  function cleanPhotos(list, who) {
    return (Array.isArray(list) ? list : [])
      .map((x) => (typeof x === 'string' ? { file: x } : x || {}))
      .map((x) => ({ file: String(x.file || '').replace(/[\\/]/g, '').slice(0, 100), at: DATE_RE.test(String(x.at || '').slice(0, 10)) ? String(x.at).slice(0, 16) : now(), author: str(x.author, 30) || who }))
      .filter((x) => x.file && photoExists(x.file))
      .slice(0, MAX_PHOTOS);
  }
  function cleanTask(body, who, old) {
    const { u, p } = findPerson(body.unit, body.patientId);
    const text = str(body.text, 2000);
    if (!text) throw fail(400, '作業の内容を入れてください', 'textRequired');
    const slot = SLOTS.includes(body.slot) ? body.slot : null;
    if (!slot) throw fail(400, '時間をえらんでください', 'slotRequired');
    const time = slot === 'time' ? str(body.time, 5) : '';
    if (slot === 'time' && !HM_RE.test(time)) throw fail(400, '時刻を入れてください', 'timeRequired');
    if (!(body.repeat in REPEATS)) throw fail(400, 'くり返しをえらんでください', 'repeatRequired');
    const startDate = old ? old.startDate : today();
    const days = REPEATS[body.repeat];
    return {
      unit: u.id,
      patientId: p.id,
      category: checkCategory('task', body.category),
      text,
      slot,
      time,
      repeat: body.repeat,
      startDate,
      untilDate: days ? addDays(startDate, days - 1) : null,
      photos: 'photos' in body ? cleanPhotos(body.photos, who) : old ? old.photos : [],
    };
  }

  // ---------- 期間が終わった作業を履歴へ ----------
  function autoEnd() {
    const t = today();
    let changed = false;
    for (const task of db.tasks) {
      if (task.endedAt || !task.untilDate || task.untilDate >= t) continue;
      const before = { ...task };
      Object.assign(task, { endedAt: `${task.untilDate} 23:59`, endReason: 'period', endedBy: '自動（期間終了）' });
      audit(null, '', 'task_end_auto', 'task', task.id, before, { ...task });
      changed = true;
    }
    if (changed) save();
  }

  // ---------- 表示用の形 ----------
  const deadlineOf = (task) => (task.slot === 'time' ? task.time : cfg.slots[task.slot].deadline);
  function taskView(task, doneMap, full) {
    const done = doneMap ? doneMap.get(task.id) : null;
    const photos = task.photos || [];
    const deadline = deadlineOf(task);
    return {
      id: task.id,
      unit: task.unit,
      patientId: task.patientId,
      category: task.category,
      text: task.text,
      slot: task.slot,
      time: task.time || '',
      repeat: task.repeat,
      startDate: task.startDate,
      untilDate: task.untilDate || null,
      deadline,
      photos: full ? photos : photos.slice(-3),
      photoCount: photos.length,
      createdAt: task.createdAt,
      createdBy: task.createdBy,
      updatedAt: task.updatedAt || null,
      updatedBy: task.updatedBy || '',
      endedAt: task.endedAt || null,
      endReason: task.endReason || '',
      endedBy: task.endedBy || '',
      done: done ? { id: done.id, at: done.done_at.slice(11, 16), author: done.author } : null,
      overdue: !task.endedAt && !done && hm() > deadline,
    };
  }
  const memoView = (m) => ({ ...m, photos: m.photos || [] });

  function board() {
    autoEnd();
    const t = today();
    const doneMap = new Map();
    for (const d of storage.doneOn(t)) if (!doneMap.has(d.task_id)) doneMap.set(d.task_id, d);
    const people = residents(false);
    const here = new Set(people.map((r) => `${r.unit}:${r.patientId}`));
    const tasks = db.tasks.filter((x) => !x.endedAt && here.has(`${x.unit}:${x.patientId}`)).map((x) => taskView(x, doneMap));
    return {
      today: t,
      now: hm(),
      config: cfg,
      units: unitList(),
      residents: people,
      categories: { task: categories('task'), memo: categories('memo') },
      tasks,
      version: db.version,
    };
  }

  // メモ・履歴：1人1枚（いちばん新しい1件＋件数）。ユニットごとの件数も
  function summary(list, dateOf, pick) {
    const o = order();
    const people = new Map(residents(true).map((r) => [`${r.unit}:${r.patientId}`, r]));
    const groups = new Map();
    for (const x of list) {
      const k = `${x.unit}:${x.patientId}`;
      if (!people.has(k)) continue;
      const g = groups.get(k) || { person: people.get(k), items: [] };
      g.items.push(x);
      groups.set(k, g);
    }
    const counts = { all: 0 };
    for (const u of units.keys()) counts[u] = 0;
    const out = [];
    for (const [k, g] of groups) {
      g.items.sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
      counts[g.person.unit] += g.items.length;
      counts.all += g.items.length;
      out.push({ ...g.person, count: g.items.length, latest: g.person.discharged ? null : pick(g.items[0]), order: o.get(k) });
    }
    out.sort((a, b) => a.order - b.order);
    return { counts, units: unitList(), residents: out.map(({ order: _o, ...r }) => r), categories: { task: categories('task'), memo: categories('memo') } };
  }
  const memoDate = (m) => m.createdAt;
  const endDate = (t) => t.endedAt;

  // ---------- API（/api/nurse/...） ----------
  function handle(method, parts, query, body, me) {
    if (!me || me.role !== 'nurse') throw fail(403, '看護師のアカウントだけが使えます', 'nurseOnly');
    const [, , resource, id, action] = parts;

    if (resource === 'board' && method === 'GET') return board();

    // ---- 分類・メモの種類を足す（同じ名前があれば、それを返す） ----
    if (resource === 'categories' && method === 'POST') {
      const kind = body.kind === 'memo' ? 'memo' : 'task';
      const name = normName(body.name).slice(0, 20);
      if (!name) throw fail(400, '名前を入れてください', 'nameRequired');
      const who = author(body);
      const same = db.categories.find((c) => c.kind === kind && !c.deletedAt && sameName(c.name, name));
      if (same) return { name: same.name, existed: true, categories: categories(kind) };
      const sort = Math.max(-1, ...db.categories.filter((c) => c.kind === kind).map((c) => c.sort)) + 1;
      const c = { id: newId(), kind, name, sort, createdAt: now(), createdBy: who };
      db.categories.push(c);
      audit(me, who, 'category_add', 'category', c.id, null, c);
      save();
      return { name, existed: false, categories: categories(kind) };
    }

    // ---- 作業 ----
    if (resource === 'tasks') {
      if (method === 'POST' && !id) {
        const who = author(body);
        const task = { id: newId(), ...cleanTask(body, who), createdAt: now(), createdBy: who };
        db.tasks.push(task);
        audit(me, who, 'task_add', 'task', task.id, null, task);
        save();
        return taskView(task);
      }
      const task = db.tasks.find((x) => x.id === id);
      if (!task) throw fail(404, '見つかりません', 'notFound');

      // 1つの作業を、写真も全部つけて読む（一覧は新しい3枚だけ）
      if (method === 'GET' && !action) {
        const doneMap = new Map(storage.doneOn(today()).filter((d) => d.task_id === task.id).map((d) => [d.task_id, d]));
        return taskView(task, doneMap, true);
      }
      if (method === 'PUT' && !action) {
        if (task.endedAt) throw fail(400, 'この作業は終了しています', 'taskEnded');
        const who = author(body);
        const before = { ...task };
        Object.assign(task, cleanTask(body, who, task), { updatedAt: now(), updatedBy: who });
        audit(me, who, 'task_edit', 'task', task.id, before, { ...task });
        save();
        autoEnd(); // くり返しを短くして、期間がもう終わっていたとき
        return taskView(task);
      }
      if (method === 'POST' && action === 'end') {
        if (task.endedAt) throw fail(400, 'この作業は終了しています', 'taskEnded');
        const who = author(body);
        if (!END_REASONS.includes(body.reason)) throw fail(400, '終了の理由をえらんでください', 'reasonRequired');
        const before = { ...task };
        Object.assign(task, { endedAt: now(), endReason: body.reason, endedBy: who });
        audit(me, who, 'task_end', 'task', task.id, before, { ...task });
        save();
        return taskView(task);
      }
      if (method === 'POST' && action === 'done') {
        if (task.endedAt) throw fail(400, 'この作業は終了しています', 'taskEnded');
        const who = author(body);
        const t = today();
        if (storage.doneOn(t).some((d) => d.task_id === task.id)) throw fail(409, 'すでに実施済みです', 'alreadyDone');
        storage.addDone({ taskId: task.id, date: t, doneAt: now(), author: who, account: me.id });
        const doneMap = new Map(storage.doneOn(t).filter((d) => d.task_id === task.id).map((d) => [d.task_id, d]));
        return taskView(task, doneMap);
      }
      // 実施済みの取り消し（2回押したとき）。記録は消さず、取り消した印をつける
      if (method === 'POST' && action === 'undo') {
        if (task.endedAt) throw fail(400, 'この作業は終了しています', 'taskEnded');
        const who = author(body);
        const t = today();
        const done = storage.doneOn(t).find((d) => d.task_id === task.id);
        if (!done) throw fail(409, '実施済みではありません', 'notDone');
        storage.undo(done.id, now(), who);
        audit(me, who, 'task_undo', 'task', task.id, { done }, { undoneAt: now(), undoneBy: who });
        return taskView(task, new Map());
      }
      // 写真を足す（何回でも）
      if (method === 'POST' && action === 'photos') {
        if (task.endedAt) throw fail(400, 'この作業は終了しています', 'taskEnded');
        const who = author(body);
        const added = cleanPhotos([{ file: body.file, author: who }], who);
        if (!added.length) throw fail(400, '写真が見つかりません', 'photoNotFound');
        if ((task.photos || []).length >= MAX_PHOTOS) throw fail(400, `写真は${MAX_PHOTOS}枚までです`, 'tooManyPhotos');
        const before = { photos: task.photos || [] };
        task.photos = [...(task.photos || []), ...added];
        audit(me, who, 'task_photo_add', 'task', task.id, before, { photos: task.photos });
        save();
        const t = today();
        const doneMap = new Map(storage.doneOn(t).filter((d) => d.task_id === task.id).map((d) => [d.task_id, d]));
        return taskView(task, doneMap);
      }
    }

    // ---- メモ（直せる・消せない） ----
    if (resource === 'memos') {
      if (method === 'GET' && !id) return summary(db.memos, memoDate, memoView);
      if (method === 'GET' && id && action) {
        findPerson(id, action, true);
        return db.memos
          .filter((m) => m.unit === id && m.patientId === action)
          .sort((a, b) => memoDate(b).localeCompare(memoDate(a)))
          .map(memoView);
      }
      if (method === 'POST' && !id) {
        const who = author(body);
        const { u, p } = findPerson(body.unit, body.patientId);
        const text = str(body.text, 4000);
        if (!text) throw fail(400, 'メモの内容を入れてください', 'textRequired');
        const m = { id: newId(), unit: u.id, patientId: p.id, type: checkCategory('memo', body.type), text, photos: cleanPhotos(body.photos, who), createdAt: now(), author: who };
        db.memos.push(m);
        audit(me, who, 'memo_add', 'memo', m.id, null, m);
        save();
        return memoView(m);
      }
      if (method === 'PUT' && id) {
        const m = db.memos.find((x) => x.id === id);
        if (!m) throw fail(404, '見つかりません', 'notFound');
        const who = author(body);
        const text = str(body.text, 4000);
        if (!text) throw fail(400, 'メモの内容を入れてください', 'textRequired');
        const { u, p } = findPerson(body.unit || m.unit, body.patientId || m.patientId, true);
        const before = { ...m };
        Object.assign(m, { unit: u.id, patientId: p.id, type: checkCategory('memo', body.type), text, photos: 'photos' in body ? cleanPhotos(body.photos, who) : m.photos, updatedAt: now(), updatedBy: who });
        audit(me, who, 'memo_edit', 'memo', m.id, before, { ...m });
        save();
        return memoView(m);
      }
      if (method === 'DELETE') throw fail(400, 'メモは消せません（直すことはできます）', 'memoNoDelete');
    }

    // ---- 履歴（見るだけ） ----
    if (resource === 'history' && method === 'GET') {
      autoEnd();
      const ended = db.tasks.filter((x) => x.endedAt);
      if (!id) return summary(ended, endDate, (x) => taskView(x, null, true));
      findPerson(id, action, true);
      return ended
        .filter((x) => x.unit === id && x.patientId === action)
        .sort((a, b) => endDate(b).localeCompare(endDate(a)))
        .map((x) => taskView(x, null, true));
    }

    throw fail(404, '見つかりません', 'notFound');
  }

  // 使っている写真（使われていない写真を消すときに残すもの）
  const usedPhotos = () => new Set([...db.tasks, ...db.memos].flatMap((x) => (x.photos || []).map((p) => p.file)));

  // ---------- 退所・ユニット移動（server / archive から呼ぶ） ----------
  const mine = (unitId, pid) => (x) => x.unit === unitId && x.patientId === pid;

  // 退所：続いている作業は「退所」で終わりにする
  function endForDischarge(unitId, pid) {
    let changed = false;
    for (const task of db.tasks.filter(mine(unitId, pid))) {
      if (task.endedAt) continue;
      const before = { ...task };
      Object.assign(task, { endedAt: now(), endReason: 'discharged', endedBy: '自動（退所）' });
      audit(null, '', 'task_end_discharge', 'task', task.id, before, { ...task });
      changed = true;
    }
    if (changed) save();
  }

  // ユニットが変わったら、看護の記録もいっしょに移す（中身は変えない）
  function moveUnit(pid, from, to) {
    if (from === to) return;
    let changed = false;
    for (const x of [...db.tasks, ...db.memos]) {
      if (x.unit !== from || x.patientId !== pid) continue;
      x.unit = to;
      changed = true;
    }
    if (changed) {
      audit(null, '', 'person_move_unit', 'person', pid, { unit: from }, { unit: to });
      save();
    }
  }

  // ケアマネジャー用：その人の看護の記録（見るだけ）
  function recordsFor(unitId, pid) {
    const memos = db.memos.filter(mine(unitId, pid)).map(memoView).sort((a, b) => memoDate(b).localeCompare(memoDate(a)));
    const tasks = db.tasks
      .filter(mine(unitId, pid))
      .map((t) => ({ ...taskView(t, null, true), doneCount: storage.doneCount(t.id) }))
      .sort((a, b) => (b.endedAt || b.createdAt).localeCompare(a.endedAt || a.createdAt));
    return { memos, tasks };
  }
  function photosFor(unitId, pid) {
    const out = [];
    for (const t of db.tasks.filter(mine(unitId, pid))) for (const p of t.photos || []) out.push({ file: p.file, at: p.at || t.createdAt, from: 'task', id: t.id });
    for (const m of db.memos.filter(mine(unitId, pid))) for (const p of m.photos || []) out.push({ file: p.file, at: p.at || m.createdAt, from: 'memo', id: m.id });
    return out;
  }
  // 写真だけ消す（記録は残る）。消した枚数は photosRemoved に残す
  function removePhotos(unitId, pid, files) {
    const set = new Set(files);
    const removed = [];
    for (const x of [...db.tasks, ...db.memos].filter(mine(unitId, pid))) {
      const keep = (x.photos || []).filter((p) => !set.has(p.file));
      const gone = (x.photos || []).length - keep.length;
      if (!gone) continue;
      removed.push(...(x.photos || []).filter((p) => set.has(p.file)).map((p) => p.file));
      x.photos = keep;
      x.photosRemoved = (x.photosRemoved || 0) + gone;
    }
    if (removed.length) save();
    return removed;
  }
  // すべて削除（ケアマネジャーのゴミ箱から30日たったとき）。消した写真のファイル名を返す
  function forgetPerson(unitId, pid) {
    const tasks = db.tasks.filter(mine(unitId, pid));
    const memos = db.memos.filter(mine(unitId, pid));
    if (!tasks.length && !memos.length) return [];
    const files = [...tasks, ...memos].flatMap((x) => (x.photos || []).map((p) => p.file));
    db.tasks = db.tasks.filter((x) => !mine(unitId, pid)(x));
    db.memos = db.memos.filter((x) => !mine(unitId, pid)(x));
    storage.forget(tasks.map((t) => t.id), memos.map((m) => m.id));
    save();
    return files;
  }

  return { handle, usedPhotos, autoEnd, endForDischarge, moveUnit, recordsFor, photosFor, removePhotos, forgetPerson, config: cfg, get version() { return db.version; } };
}

module.exports = { createNurse, cleanConfig, DEFAULT_CONFIG, DEFAULT_CATEGORIES };
