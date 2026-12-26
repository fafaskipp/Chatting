// 介護日記 8ユニット版 — 1台のサーバーで、ユニットごとに別々の記録を保存する（外部ライブラリ不要）
// 使い方: node server.js  → 表示される http://<IP>:3000 を他のパソコン/スマホのブラウザで開く
// ユニットごとに http://<IP>:3000/u/<ユニットID>/ で開く。ユニットの一覧は units.json

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createStore, localDate, VISIT_RE } = require('./lib/store');
const { createTranslator } = require('./lib/translator');
const { createAuth } = require('./lib/auth');
const { createNurse } = require('./lib/nurse');
const { createNurseStorage } = require('./lib/nurse-storage');
const { openDatabase, sqliteVersion, nodeSupported } = require('./lib/sqlite-db');
const { createArchive } = require('./lib/archive');
const { createReports } = require('./lib/reports');
const { createFeedback } = require('./lib/feedback');
const SCHEMAS = require('./lib/schemas');

const PORT = Number(process.env.PORT) || 3000;
// デモ用のサーバーだけ：はじめのパスワードのままでも使える（本番では使わない）
const ALLOW_DEFAULT_PW = process.env.KAIGO_DEMO === '1';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UNITS_FILE = process.env.UNITS_FILE || path.join(ROOT, 'units.json');
const NURSE_CONFIG_FILE = process.env.NURSE_CONFIG_FILE || path.join(ROOT, 'nurse.json');
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100MB（短い動画まで）
const TRASH_DAYS = 30; // ゴミ箱はこの日数で自動的に完全削除
const MAX_JSON_BYTES = 1024 * 1024;
const SLOT_COUNT = Number(process.env.SLOTS) || 10; // 利用者の枠の数

// データベースは SQLite（Node.js 22.13 以上に入っている）。古い Node.js なら、わかりやすく止める
if (!nodeSupported()) {
  console.log('');
  console.log(`  [!] Node.js di komputer ini versi ${process.versions.node}. Kaigo Nikki sekarang memakai database SQLite`);
  console.log('      yang ada di dalam Node.js versi 22.13 ke atas.');
  console.log('      Instal Node.js versi LTS terbaru dari https://nodejs.org/ lalu jalankan start.bat lagi.');
  console.log('      (Data lama tidak hilang. Data akan dipindahkan otomatis saat server pertama kali jalan.)');
  console.log('');
  process.exit(1);
}
const SQLITE_VERSION = sqliteVersion();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
  '.3gp': 'video/3gpp',
};
const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v', '.3gp']);
const UPLOAD_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', ...VIDEO_EXT]);

// ---------- ユニット（units.json） ----------

function loadUnitConfigs() {
  const list = JSON.parse(fs.readFileSync(UNITS_FILE, 'utf8'));
  const seen = new Set();
  return list.map((u) => {
    if (!u || !/^[a-z0-9_-]{1,32}$/.test(u.id || '')) throw new Error(`units.json: id が正しくありません (${JSON.stringify(u && u.id)}) — 半角の英数字・- _ だけ`);
    if (seen.has(u.id)) throw new Error(`units.json: id が重なっています (${u.id})`);
    seen.add(u.id);
    return { id: u.id, name: String(u.name || u.id).slice(0, 40), color: u.color || '#1565c0', shape: u.shape || 'round' };
  });
}

// ---------- ユニットごとのデータベース（JSON ファイル） ----------

const translatorInstalled =
  process.env.KAIGO_TRANSLATE !== 'off' &&
  (Boolean(process.env.TRANSLATOR_URL) || process.env.TRANSLATOR_FAKE === '1' || fs.existsSync(path.join(__dirname, 'translator', 'model', 'model.bin')));

// 前の版の db.json（SQLite に移すときに1回だけ読む）。壊れていたら JSON のバックアップから読む
function readLegacyJson(dbFile, backupDir, label) {
  if (!fs.existsSync(dbFile)) return null;
  try {
    return JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  } catch {
    console.log(`  [!] ${label}: db.json rusak. Mencoba backup JSON terbaru...`);
    const backups = fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => /^db-.*\.json$/.test(f)).sort().reverse() : [];
    for (const f of backups) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8'));
        console.log(`      Data diambil dari backup ${f}.`);
        return data;
      } catch {}
    }
    console.log('      Tidak ada backup JSON yang bisa dipakai. Mulai dengan data kosong.');
    return null;
  }
}

// 1ユニット分の「記録の入れ物」：自分だけのフォルダ（data/units/<id>/）に、kaigo.db（SQLite）・写真・バックアップを持つ
function createUnit(cfg) {
  const dir = path.join(DATA_DIR, 'units', cfg.id);
  const uploadDir = path.join(dir, 'uploads');
  const dbFile = path.join(dir, 'db.json');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const database = openDatabase({
    file: path.join(dir, 'kaigo.db'),
    backupDir,
    label: `unit ${cfg.id}`,
    schema: SCHEMAS.UNIT,
    legacy: () => readLegacyJson(dbFile, backupDir, cfg.id),
    legacyFiles: [dbFile],
  });
  const unit = { id: cfg.id, cfg, dir, uploadDir, database };
  unit.store = createStore({
    db: database.data,
    translate: translatorInstalled,
    slotCount: SLOT_COUNT,
    trashDays: TRASH_DAYS,
    newId,
    unitId: cfg.id,
    unitExists: (id) => id !== cfg.id && units.has(id),
    mediaExists: (file) => fs.existsSync(path.join(uploadDir, path.basename(file))),
    removeMedia: (file) => fs.unlink(path.join(uploadDir, path.basename(file)), () => {}),
    onChange: () => {
      saveDb();
      dailyBackup();
    },
  });

  // 変わった行だけを SQLite に書く（1回の保存は1つのトランザクション）
  // 同時に何人が保存しても、Node は1件ずつ順番に処理するので記録は失われない
  function saveDb() {
    database.save(unit.store.db);
  }

  // 1日1回、起動時と書き込み時に自動バックアップ（直近30日分を保持）
  function dailyBackup() {
    try {
      database.dailyBackup(localDate());
    } catch (err) {
      console.error(`  [!] ${cfg.id}: backup gagal: ${err.message}`);
    }
  }

  // 入力画面で写真を追加して「やめる」と、どの記録にも使われない写真が残るので、1日たったら消す
  function removeOrphanUploads() {
    const used = new Set(unit.store.db.notes.flatMap((n) => n.media.map((m) => m.file)));
    const dayAgo = Date.now() - 86400000;
    for (const f of fs.readdirSync(uploadDir)) {
      if (used.has(f)) continue;
      const full = path.join(uploadDir, f);
      try {
        if (fs.statSync(full).mtimeMs < dayAgo) fs.unlinkSync(full);
      } catch {}
    }
  }

  unit.saveDb = saveDb;
  unit.housekeeping = () => {
    try {
      unit.store.purgeExpiredTrash();
      removeOrphanUploads();
    } catch (err) {
      console.error(err);
    }
  };

  // 画面の上の名前は、はじめは units.json の名前。あとから「⚙️ 管理」で変えられる
  if (!unit.store.db.settings.unitName) unit.store.db.settings.unitName = cfg.name;
  // 起動時の形そろえ（古いデータの直し）と、db.json からの引っ越しをここで保存する
  saveDb();
  database.finishMigration();
  dailyBackup();
  return unit;
}

const units = new Map(); // id -> unit（下の起動のところで入れる）

// 「⚙️ 管理」に出す、データベースの種類と大きさ
function dbInfo(unit) {
  return { type: 'sqlite', sqlite: SQLITE_VERSION, node: process.versions.node, sizeBytes: unit.database.sizeBytes() };
}
const SERVER_STARTED = Date.now(); // サーバーを入れかえて起動しなおしたら変わる（古い画面を読みなおすため）

function newId() {
  return crypto.randomBytes(8).toString('hex');
}


// アカウントの種類ごとに開けるマニュアル
// 説明書：ユニットはユニット用だけ、看護師は看護師用だけ、ケアマネジャーは3つ全部
const manualRoles = (me) => ({ unit: ['unit'], nurse: ['nurse'], care: ['care', 'nurse', 'unit'] }[me.role] || []);

// ---------- HTTP ヘルパー ----------

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_JSON_BYTES) {
        reject(Object.assign(new Error('データが大きすぎます'), { status: 413, code: 'tooLarge' }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('データの形式が正しくありません'), { status: 400, code: 'badJson' }));
      }
    });
    req.on('error', reject);
  });
}

// ファイルが途中で消えても、サーバー全体が止まらないようにする
function pipeFile(stream, res) {
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function serveFile(req, res, filePath, extraHeaders = {}) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendJson(res, 404, { error: '見つかりません', code: 'notFound' });
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    // 動画の再生位置移動のために Range に対応
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
      if (m && !m[1] && m[2]) {
        start = Math.max(0, stat.size - parseInt(m[2], 10));
        end = stat.size - 1;
      }
      if (start >= stat.size || end >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        ...extraHeaders,
      });
      return pipeFile(fs.createReadStream(filePath, { start, end }), res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', ...extraHeaders });
    pipeFile(fs.createReadStream(filePath), res);
  });
}

// 写真・動画を受けとって uploadDir に保存する（ユニットの記録と、看護のページで使う）
function receiveUpload(req, res, uploadDir, onlyImages) {
  const original = decodeURIComponent(String(req.headers['x-filename'] || 'file'));
  let ext = path.extname(original).toLowerCase();
  if (!UPLOAD_EXT.has(ext) || (onlyImages && VIDEO_EXT.has(ext))) return sendJson(res, 400, { error: 'この種類のファイルは使えません（写真か動画を選んでください）', code: 'badFileType' });
  if (ext === '.jpeg') ext = '.jpg';
  const length = Number(req.headers['content-length'] || 0);
  if (length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'ファイルが大きすぎます（100MBまで）', code: 'fileTooBig' });
  const file = `${Date.now()}-${newId()}${ext}`;
  const target = path.join(uploadDir, file);
  const out = fs.createWriteStream(target);
  let size = 0;
  let failed = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_UPLOAD_BYTES && !failed) {
      failed = true;
      req.unpipe(out);
      out.destroy();
      fs.unlink(target, () => {});
      sendJson(res, 413, { error: 'ファイルが大きすぎます（100MBまで）', code: 'fileTooBig' });
    }
  });
  // 途中で通信が切れたら、書きかけのファイルを消す
  req.on('aborted', () => {
    failed = true;
    out.destroy();
    fs.unlink(target, () => {});
  });
  req.pipe(out);
  out.on('finish', () => {
    if (failed) return;
    const type = VIDEO_EXT.has(ext) ? 'video' : 'image';
    sendJson(res, 201, { file, type });
  });
  out.on('error', () => {
    if (!failed) sendJson(res, 500, { error: '保存に失敗しました', code: 'saveFailed' });
  });
}

// ---------- API ----------

// apiPath は、ユニットの名前を取りのぞいた '/api/notes/..' の形
async function handleApi(req, res, url, unit, apiPath) {
  const { store, uploadDir } = unit;
  const parts = apiPath.split('/').filter(Boolean); // ['api', 'notes', id?, action?]
  const me = req.me;
  // だれが何をしてよいかは、画面ではなくここ（サーバー）で決める
  const perms = auth.authorize(me, unit.id, req.method, parts, store);
  const resource = parts[1];
  const method = req.method;

  if (resource === 'info' && method === 'GET') {
    return sendJson(res, 200, { addresses: lanAddresses(), port: PORT, slots: SLOT_COUNT, trashDays: TRASH_DAYS, translator: translator.status(), database: dbInfo(unit), unit: { id: unit.id, name: unit.cfg.name }, me, perms });
  }

  // 写真・動画のアップロード（本文はファイルそのもの）
  if (resource === 'upload' && method === 'POST') return receiveUpload(req, res, uploadDir);

  const body = method === 'POST' || method === 'PUT' ? await readJson(req) : {};
  // 退所：記録・予定・写真をケアマネジャーの「退所者」へ移す。枠は空きになる（ユニットの持ち主だけ）
  if (resource === 'patients' && parts[2] && parts[3] === 'discharge' && method === 'POST') {
    return sendJson(res, 200, archive.discharge(unit.id, parts[2], me));
  }
  // 削除は、記録が1件もない人だけ（まちがえて登録したとき）。記録がある人は「退所」
  if (resource === 'patients' && parts[2] && !parts[3] && method === 'DELETE') {
    const r = nurse.recordsFor(unit.id, parts[2]);
    if (r.memos.length || r.tasks.length) throw Object.assign(new Error('看護の記録があるので削除できません。「退所」を使ってください'), { status: 400, code: 'hasRecords' });
  }
  // ほかのユニットが書きたす記録：書いた人は自動でそのユニットの名前（例：かきの木）
  if (perms.addOnly && parts[1] === 'notes') body.author = me.name;
  // ユニットの「となりのユニット」は、ケアマネジャーが決めた夜勤のペア（ユニットの画面からは変えない）
  const result = store.handle(method, apiPath, url.searchParams, body, { by: me.id, byName: me.name });
  if (resource === 'settings') return sendJson(res, 200, { ...result, neighborUnit: archive.pairOf(unit.id), pairFixed: true });
  return sendJson(res, 200, result);
}

// ---------- ケアマネジャー（/api/care/...） ----------
async function handleCare(req, res, url, parts, me) {
  const [resource, id, action] = parts;
  const method = req.method;
  const ok = (v) => sendJson(res, 200, v);
  const immutable = { 'Cache-Control': 'private, max-age=31536000, immutable' };
  const fileArg = () => path.basename(decodeURIComponent(parts.slice(1).join('/')));
  if (resource === 'archive-media' && method === 'GET') {
    const f = fileArg();
    if (!archive.ownsUnitFile(f)) return sendJson(res, 404, { error: '見つかりません', code: 'notFound' });
    return serveFile(req, res, path.join(archive.uploadDir, f), immutable);
  }
  if (resource === 'nurse-photo' && method === 'GET') {
    const f = fileArg();
    if (!archive.ownsNurseFile(f)) return sendJson(res, 404, { error: '見つかりません', code: 'notFound' });
    return serveFile(req, res, path.join(nurse.uploadDir, f), immutable);
  }
  if (resource === 'reports' && id && action === 'view' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(reports.viewHtml(id));
  }
  if (resource === 'reports' && id && action === 'file' && method === 'GET') {
    const r = reports.file(id);
    return serveFile(req, res, r.path, { 'Cache-Control': 'no-store', 'Content-Disposition': `inline; filename="report${path.extname(r.path)}"; filename*=UTF-8''${encodeURIComponent(r.name)}` });
  }
  const body = method === 'POST' || method === 'PUT' ? await readJson(req) : {};
  if (resource === 'archive') {
    if (method === 'GET' && !id) return ok({ people: archive.list(), units: careUnits(), trashDays: TRASH_DAYS });
    if (method === 'GET' && id && !action) return ok(archive.detail(id));
    if (method === 'GET' && action === 'gallery') return ok(archive.gallery(id));
    if (method === 'POST' && action === 'photos-delete') return ok(archive.deletePhotos(id, body.files, body.all === true));
    if (method === 'POST' && action === 'trash') return ok(archive.trash(id, me));
    if (method === 'POST' && action === 'restore') return ok(archive.restore(id));
    if (method === 'POST' && action === 'readmit') return ok(archive.readmit(id, body.unit, body.slot));
  }
  if (resource === 'settings') {
    if (method === 'GET') return ok(archive.getSettings());
    if (method === 'PUT' && id === 'pairs') return ok(archive.setPairs(body.pairs, me));
    if (method === 'PUT') return ok(archive.setSettings(body, me));
  }
  // 消された記録（ユニットのゴミ箱にあるもの、30日すぎて画面から消えたもの）。ケアマネジャーは見るだけ
  if (resource === 'deleted' && method === 'GET') return ok(deletedRecords(url.searchParams.get('unit') || ''));
  if (resource === 'residents' && method === 'GET') return ok({ units: careUnits(true) });
  if (resource === 'move' && method === 'POST') return ok(archive.moveResident(body.from, body.patientId, body.to, body.slot));
  if (resource === 'reports') {
    if (method === 'GET' && !id) return ok(reports.list());
    if (method === 'POST' && !id) {
      const r = await reports.rebuild(body.kind, body.period, me);
      archive.purgeExpired(); // 報告を待っていた退所者（ゴミ箱で30日すぎ）があれば、ここで消す
      return ok(r);
    }
    if (method === 'POST' && action === 'read') return ok(reports.markRead(id, me));
  }
  return sendJson(res, 404, { error: '見つかりません', code: 'notFound' });
}

// 消された記録の一覧（ケアマネジャー）。記録は消えず、ここで見られる
function deletedRecords(unitId) {
  const out = [];
  for (const u of units.values()) {
    if (unitId && u.id !== unitId) continue;
    const name = u.store.db.settings.unitName || u.cfg.name;
    const who = (pid) => {
      const p = pid && u.store.db.patients.find((x) => x.id === pid);
      return p ? p.name : '';
    };
    for (const n of u.store.db.notes) {
      if (!n.deletedAt || n.deletedWithPatient) continue;
      out.push({ kind: 'note', unit: u.id, unitName: name, color: u.cfg.color, id: n.id, date: n.date, time: n.time, category: n.category, important: n.important, patient: who(n.patientId), author: n.author, text: n.text, media: (n.media || []).length, deletedAt: n.deletedAt, deletedBy: n.deletedBy || '', hiddenAt: n.hiddenAt || null, history: n.history || [] });
    }
    for (const e of u.store.db.events) {
      if (!e.deletedAt || e.deletedWithPatient) continue;
      out.push({ kind: 'event', unit: u.id, unitName: name, color: u.cfg.color, id: e.id, date: e.date, time: e.time, category: '予定', patient: who(e.patientId), author: '', text: e.title + (e.memo ? '\n' + e.memo : ''), media: 0, deletedAt: e.deletedAt, deletedBy: e.deletedBy || '', hiddenAt: e.hiddenAt || null, history: [] });
    }
  }
  out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  return { items: out.slice(0, 500), total: out.length, units: [...units.values()].map((u) => ({ id: u.id, name: u.store.db.settings.unitName || u.cfg.name, color: u.cfg.color })) };
}

// ユニットごとの、空いている枠と入所中の人
function careUnits(withPeople) {
  return [...units.values()].map((u) => {
    const active = u.store.db.patients.filter((x) => !x.deletedAt).sort((a, b) => a.slot - b.slot);
    const used = new Set(active.map((x) => x.slot));
    const free = [];
    for (let i = 1; i <= SLOT_COUNT; i++) if (!used.has(i)) free.push(i);
    const out = { id: u.id, name: u.store.db.settings.unitName || u.cfg.name, color: u.cfg.color, free };
    if (withPeople) out.people = active.map((x) => ({ id: x.id, slot: x.slot, name: x.name, kana: x.kana || '', room: x.room || '' }));
    return out;
  });
}

// ---------- サーバー ----------

// 全ユニットの名前と、きょうの記録の数（ユニットえらびの画面で使う）
function unitList(me) {
  const today = localDate();
  const pair = me && me.role === 'unit' ? archive.pairOf(me.unit) : '';
  return [...units.values()].map((u) => {
    const notes = u.store.db.notes.filter((n) => !n.deletedAt && n.date === today);
    return {
      id: u.id,
      name: u.store.db.settings.unitName || u.cfg.name,
      color: u.cfg.color,
      shape: u.cfg.shape,
      today: notes.length,
      important: notes.filter((n) => n.important).length,
      // ユニットのアカウント：開けるのは自分とペアだけ（ほかは鍵のマーク）
      allowed: !me || me.role !== 'unit' || u.id === me.unit || u.id === pair,
      pair: Boolean(pair) && u.id === pair,
    };
  });
}

// 看護師・ケアマネジャーのホームに出す「この1週間の大事なこと」：全ユニットの、直近7日の重要な記録とヒヤリ・事故
// 朝はまだ記録が少なく、休みの次の日でも1週間分を1ページで読めるように、今日・昨日…の順に返す
const OVERVIEW_DAYS = 7;
function overview(me) {
  if (me.role === 'unit') throw Object.assign(new Error('この操作はできません'), { status: 403, code: 'staffOnly' });
  const days = [];
  for (let i = 0; i < OVERVIEW_DAYS; i++) days.push(localDate(new Date(Date.now() - i * 86400000)));
  const from = days[days.length - 1];
  const out = [];
  for (const u of units.values()) {
    const name = u.store.db.settings.unitName || u.cfg.name;
    for (const n of u.store.db.notes) {
      if (n.deletedAt || n.date < from || n.date > days[0]) continue;
      const incident = u.store.isIncident(n);
      if (!n.important && !incident) continue;
      const p = n.patientId && u.store.db.patients.find((x) => x.id === n.patientId);
      out.push({ unit: u.id, unitName: name, color: u.cfg.color, id: n.id, date: n.date, time: n.time, category: n.category, important: n.important, incident, incidentKind: u.store.incidentKind(n), patient: p ? p.name : '', author: n.author, text: n.text, tr: n.tr });
    }
  }
  // 新しい日が上。同じ日の中は、新しい時刻が上
  out.sort((a, b) => (b.date + (b.time || '00:00')).localeCompare(a.date + (a.time || '00:00')));
  return { days, items: out };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // ---------- ログイン（だれでも使える入り口） ----------
    if (p === '/api/accounts/public' && req.method === 'GET') {
      const byId = new Map([...units.values()].map((u) => [u.id, u.cfg]));
      return sendJson(res, 200, auth.publicList().map((a) => ({ ...a, color: a.unit && byId.get(a.unit) ? byId.get(a.unit).color : '', shape: a.unit && byId.get(a.unit) ? byId.get(a.unit).shape : '' })));
    }
    if (p === '/api/login' && req.method === 'POST') {
      const body = await readJson(req);
      const r = auth.login(body.id, body.password);
      res.setHeader('Set-Cookie', r.cookie);
      // はじめのパスワード（IDと同じ）のままなら、まずパスワードを変える画面へ
      const home = r.account.mustChange && !ALLOW_DEFAULT_PW ? '/account.html?first=1' : r.account.role === 'unit' ? `/u/${r.account.unit}/` : '/';
      return sendJson(res, 200, { account: r.account, home });
    }
    // サーバーを起動した時刻（古い画面が、自分で読みなおすため。ログイン前でも使う）
    if (p === '/api/started' && req.method === 'GET') return sendJson(res, 200, { started: SERVER_STARTED });
    if (p === '/api/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', auth.logout(req));
      return sendJson(res, 200, { ok: true });
    }

    // ---------- ここから先は、ログインが必要 ----------
    const me = auth.who(req);
    req.me = me;
    const isApi = p.startsWith('/api/') || /^\/u\/[^/]+\/(api|uploads)\//.test(p);
    // 画面の部品（.js / .css / 辞書）は記録を含まないので、ログイン前でも読める。記録・写真・画面そのものは読めない
    const isAsset = !isApi && /\.(js|css|gz|txt|md|svg|png|ico|woff2)$/.test(p) && !p.includes('/uploads/');
    if (!me && !isAsset && p !== '/login.html') {
      if (isApi) return sendJson(res, 401, { error: 'ログインしてください', code: 'unauthorized' });
      res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (me && p === '/login.html' && !url.searchParams.has('switch')) {
      res.writeHead(302, { Location: me.role === 'unit' ? `/u/${me.unit}/` : '/', 'Cache-Control': 'no-store' });
      return res.end();
    }

    // はじめのパスワードのままの人は、パスワードを変えるまで、ほかの画面・記録を開けない（サーバーで止める）
    if (me && me.mustChange && !ALLOW_DEFAULT_PW && !isAsset && !['/account.html', '/api/me', '/api/me/password', '/api/logout'].includes(p)) {
      if (isApi) return sendJson(res, 403, { error: '先にパスワードを変えてください', code: 'mustChange' });
      res.writeHead(302, { Location: '/account.html?first=1', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (p === '/api/me' && req.method === 'GET') return sendJson(res, 200, me);
    // マニュアル（docs/ の HTML・PDF）。ログインした人だけ。紙に印刷しなくても、アプリの中で読める
    // マニュアルは3つ（ユニット・看護師・ケアマネジャー）。/manual の画面でタブにして出す。
    // ユニットのアカウントはユニットの分だけ、看護師・ケアマネジャーは看護師とケアマネジャーの分だけ開ける
    if (p === '/manual' || p === '/manual/' || p === '/docs/manual-ja.html' || p === '/docs/manual-ja.pdf') {
      res.writeHead(302, { Location: '/manual.html', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const dm = /^\/docs\/([\w-]+\.(?:html|pdf))$/.exec(p);
    if (dm && req.method === 'GET') {
      const mm = /^manual-(unit|nurse|care)-/.exec(dm[1]);
      if (mm && !manualRoles(me).includes(mm[1])) return sendJson(res, 403, { error: 'このマニュアルは開けません', code: 'manualRole' });
      return serveFile(req, res, path.join(ROOT, 'docs', dm[1]), { 'Cache-Control': 'no-cache' });
    }
    // QRコード用：ほかの端末から届くアドレス（QRコードはログインしてから）
    if (p === '/api/addresses' && req.method === 'GET') return sendJson(res, 200, { addresses: lanAddresses(), port: PORT });
    if (p === '/api/me/password' && req.method === 'PUT') {
      const body = await readJson(req);
      return sendJson(res, 200, auth.changeOwnPassword(req, me, body.current, body.next));
    }
    if (p === '/api/accounts' && req.method === 'GET') return sendJson(res, 200, auth.adminList(me));
    const am = /^\/api\/accounts\/([a-z0-9_-]+)$/.exec(p);
    if (am && req.method === 'PUT') return sendJson(res, 200, auth.adminUpdate(me, am[1], await readJson(req)));

    // ご意見ボックス（だれでも書ける・投票・コメント。状態を変える・非表示はケアマネジャーだけ）
    if (p === '/api/feedback' || p.startsWith('/api/feedback/')) {
      const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {};
      return sendJson(res, 200, feedback.handle(req.method, p.split('/').filter(Boolean).slice(2), body, me));
    }
    // ユニットえらび（ホーム）用
    if (p === '/api/units' && req.method === 'GET') return sendJson(res, 200, unitList(me));
    if (p === '/api/overview' && req.method === 'GET') return sendJson(res, 200, overview(me));
    // 看護師のページ（看護師アカウントだけ）：チェックリスト・メモ・履歴。データは data/nurse/ だけに入る
    if (p === '/nurse.html' && me.role !== 'nurse') {
      res.writeHead(302, { Location: me.role === 'unit' ? `/u/${me.unit}/` : '/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (p.startsWith('/api/nurse/')) {
      if (me.role !== 'nurse') return sendJson(res, 403, { error: '看護師のアカウントだけが使えます', code: 'nurseOnly' });
      if (p === '/api/nurse/upload' && req.method === 'POST') return receiveUpload(req, res, nurse.uploadDir, true);
      if (p.startsWith('/api/nurse/uploads/') && req.method === 'GET') {
        const file = path.basename(decodeURIComponent(p.slice('/api/nurse/uploads/'.length)));
        return serveFile(req, res, path.join(nurse.uploadDir, file), { 'Cache-Control': 'private, max-age=31536000, immutable' });
      }
      const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {};
      return sendJson(res, 200, nurse.handle(req.method, p.split('/').filter(Boolean), url.searchParams, body, me));
    }
    // ケアマネジャーのページ（退所者・ユニット移動・月次報告）。ケアマネジャーのアカウントだけ
    if (p === '/care.html' && me.role !== 'care') {
      res.writeHead(302, { Location: me.role === 'unit' ? `/u/${me.unit}/` : '/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (p.startsWith('/api/care/')) {
      if (me.role !== 'care') return sendJson(res, 403, { error: 'ケアマネジャーのアカウントだけが使えます', code: 'careOnly' });
      return await handleCare(req, res, url, p.split('/').filter(Boolean).slice(2), me);
    }
    // /u/<ユニットID>/...  → そのユニットだけの記録・写真・画面
    const m = /^\/u\/([^/]+)(\/.*)?$/.exec(p);
    if (m) {
      const unit = units.get(decodeURIComponent(m[1]));
      if (!unit) return sendJson(res, 404, { error: '見つかりません', code: 'notFound' });
      const rest = m[2] || '/';
      // ユニットのアカウントが開けるのは、自分のユニットと、夜勤のペアのユニットだけ（看護師・ケアマネジャーは全部）
      if (me && me.role === 'unit' && me.unit !== unit.id && archive.pairOf(me.unit) !== unit.id) {
        if (rest.startsWith('/api/') || rest.startsWith('/uploads/')) return sendJson(res, 403, { error: 'このユニットは見られません（夜勤のペアではありません）', code: 'notPair' });
        res.writeHead(302, { Location: `/u/${me.unit}/`, 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (!m[2]) {
        res.writeHead(301, { Location: `/u/${unit.id}/${url.search}` });
        return res.end();
      }
      if (rest.startsWith('/api/')) return await handleApi(req, res, url, unit, rest);
      if (rest.startsWith('/uploads/')) {
        const file = path.basename(decodeURIComponent(rest.slice('/uploads/'.length)));
        return serveFile(req, res, path.join(unit.uploadDir, file), { 'Cache-Control': 'max-age=31536000, immutable' });
      }
      return servePublic(req, res, rest === '/' ? '/index.html' : rest);
    }

    // トップページ＝ユニットえらび
    return servePublic(req, res, p === '/' ? '/launcher.html' : p, true);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, err.status || 500, err.status
        ? { error: err.message, code: err.code, params: err.params }
        : { error: 'サーバーでエラーが起きました', code: 'server' });
    }
    if (!err.status) console.error(err);
  }
});

function servePublic(req, res, rel, isRoot) {
  rel = decodeURIComponent(rel);
  // 記録の画面（index.html）はユニットの中でだけ開く
  if (isRoot && rel === '/index.html') {
    res.writeHead(302, { Location: '/' });
    return res.end();
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { error: '禁止されています', code: 'forbidden' });
  const longCache = rel.startsWith('/furigana/dict/') || rel.endsWith('.woff2');
  return serveFile(req, res, filePath, { 'Cache-Control': longCache ? 'max-age=31536000, immutable' : 'no-cache' });
}

// 家や施設の Wi-Fi でよく使うアドレス（192.168.x.x）を先に出す
function lanAddresses() {
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address)
    .sort((a, b) => rank(a) - rank(b));
}

const unitConfigs = loadUnitConfigs();
for (const cfg of unitConfigs) units.set(cfg.id, createUnit(cfg));
const auth = createAuth({ dataDir: DATA_DIR, units: unitConfigs });
// 看護師のページの設定（nurse.json がなければ、はじめの値）
function loadNurseConfig() {
  if (!fs.existsSync(NURSE_CONFIG_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(NURSE_CONFIG_FILE, 'utf8'));
  } catch (err) {
    console.log(`  [!] nurse.json tidak bisa dibaca (${err.message}). Memakai pengaturan awal.`);
    return null;
  }
}
const nurseStorage = createNurseStorage({ dataDir: DATA_DIR, localDate });
let archive = null; // 下で作る（看護師のページが「退所した人」を知るため）
const nurse = createNurse({
  storage: nurseStorage,
  units,
  newId,
  config: loadNurseConfig(),
  discharged: () => (archive ? archive.discharged() : []),
  photoExists: (f) => fs.existsSync(path.join(nurseStorage.uploadDir, f)),
});
nurse.uploadDir = nurseStorage.uploadDir;
nurse.close = nurseStorage.close;
// 写真をえらんで保存しなかったときなど、どこにも使われていない写真を1日たったら消す
nurse.housekeeping = () => {
  try {
    nurse.autoEnd();
    const used = nurse.usedPhotos();
    const dayAgo = Date.now() - 86400000;
    for (const f of fs.readdirSync(nurse.uploadDir)) {
      if (used.has(f)) continue;
      const full = path.join(nurse.uploadDir, f);
      if (fs.statSync(full).mtimeMs < dayAgo) fs.unlinkSync(full);
    }
  } catch (err) {
    console.error(err);
  }
};

// 退所者の記録（data/archive/）。月次報告ができた月の分だけ、完全に消せる
let reports = null;
archive = createArchive({
  dataDir: DATA_DIR,
  units,
  nurse,
  nurseUploadDir: nurseStorage.uploadDir,
  trashDays: TRASH_DAYS,
  slotCount: SLOT_COUNT,
  reportExists: (month) => Boolean(reports && reports.hasMonth(month)),
});
archive.migrateOldTrash();
archive.seedPairs();
reports = createReports({ dataDir: DATA_DIR, units, archive, visitRe: VISIT_RE });
// ご意見ボックス（data/feedback/）。全ユニット・看護師・ケアマネジャーで、アプリへの意見を出し合う
const feedback = createFeedback({
  dataDir: DATA_DIR,
  unitInfo: (id) => {
    const u = units.get(id);
    return u ? { name: u.store.db.settings.unitName || u.cfg.name, color: u.cfg.color } : null;
  },
});

const translator = createTranslator({ stores: () => [...units.values()].map((u) => u.store), rootDir: __dirname });
translator.start();

// 終わるときは、受付を止めてからデータベースをきちんと閉じる
function closeAll() {
  translator.stop();
  for (const u of units.values()) u.database.close();
  nurse.close();
  archive.close();
  feedback.close();
  if (reports) reports.close();
  auth.close();
}
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  process.exit(0); // exit のときに closeAll が動く
}
process.on('exit', closeAll);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown); // Windows でウィンドウを閉じたとき

function housekeeping() {
  for (const u of units.values()) u.housekeeping();
  nurse.housekeeping();
  feedback.dailyBackup();
  try {
    archive.purgeExpired();
  } catch (err) {
    console.error(err);
  }
  // 月次報告（1日）・年度報告（4月1日）。止まっていた月も作る。作ったあとで、消してよい退所者を消す
  reports
    .autoRun()
    .then(() => archive.purgeExpired())
    .catch((err) => console.error(err));
}
housekeeping();
setInterval(housekeeping, 60 * 60 * 1000);
// 日付が変わってすぐ（0:05ごろ）にも報告を作る
setInterval(() => {
  const d = new Date();
  if (d.getHours() === 0 && d.getMinutes() === 5) reports.autoRun().catch((err) => console.error(err));
}, 60 * 1000);
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log('');
    console.log(`  [!] Port ${PORT} sudah dipakai. Kemungkinan server Kaigo Nikki sudah berjalan.`);
    console.log(`      Buka saja http://localhost:${PORT} di browser.`);
    console.log('');
    process.exit(1);
  }
  throw err;
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  介護日記（8ユニット版）サーバーが起動しました');
  console.log('  ───────────────────────────────');
  console.log(`  このパソコン:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  ほかの端末から: http://${ip}:${PORT}`);
  console.log(`  ユニット: ${[...units.values()].map((u) => u.cfg.name).join('、')}`);
  console.log(`  データの保存先: ${DATA_DIR}  (SQLite ${SQLITE_VERSION})`);
  console.log('  終了するときは このウィンドウを閉じてください');
  console.log('');
});
