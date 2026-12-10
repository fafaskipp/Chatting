// 介護日記 — オフラインで動く LAN 共有サーバー（外部ライブラリ不要）
// 使い方: node server.js  → 表示される http://<IP>:3000 を他のパソコン/スマホのブラウザで開く

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createStore, localDate } = require('./lib/store');
const { createTranslator } = require('./lib/translator');
const { openDatabase, hasSqlite } = require('./lib/sqlite-db');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json'); // 前の版のデータ（あれば SQLite に移す）
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100MB（短い動画まで）
const TRASH_DAYS = 30; // ゴミ箱はこの日数で自動的に完全削除
const MAX_JSON_BYTES = 1024 * 1024;
const SLOT_COUNT = Number(process.env.SLOTS) || 10; // 利用者の枠の数

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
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
const UPLOAD_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.mp4', '.mov', '.webm', '.m4v', '.3gp']);

// ---------- データベース（SQLite：data/kaigo.db） ----------

const NODE_MAJOR = Number(process.versions.node.split('.')[0]);
const NODE_MINOR = Number(process.versions.node.split('.')[1]);
if (!hasSqlite() || NODE_MAJOR < 22 || (NODE_MAJOR === 22 && NODE_MINOR < 13)) {
  console.log('');
  console.log(`  [!] Node.js di komputer ini versi ${process.versions.node}. Kaigo Nikki sekarang memakai database SQLite`);
  console.log('      yang ada di dalam Node.js versi 22.13 ke atas.');
  console.log('      Instal Node.js versi LTS terbaru dari https://nodejs.org/ lalu jalankan start.bat lagi.');
  console.log('      (Data lama tidak hilang. Data akan dipindahkan otomatis saat server pertama kali jalan.)');
  console.log('');
  process.exit(1);
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

// 前の版の db.json（SQLite に移すときに1回だけ読む）。壊れていたら JSON のバックアップから読む
function loadLegacyJson() {
  if (!fs.existsSync(DB_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    console.log('  [!] db.json rusak. Mencoba backup JSON terbaru...');
    const backups = fs.readdirSync(BACKUP_DIR).filter((f) => /^db-.*\.json$/.test(f)).sort().reverse();
    for (const f of backups) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf8'));
        console.log(`      Data diambil dari backup ${f}.`);
        return data;
      } catch {}
    }
    console.log('      Tidak ada backup JSON yang bisa dipakai.');
    return null;
  }
}

const database = openDatabase({ dataDir: DATA_DIR, backupDir: BACKUP_DIR, keepBackups: 30, legacyJson: loadLegacyJson });

const translatorInstalled =
  process.env.KAIGO_TRANSLATE !== 'off' &&
  (Boolean(process.env.TRANSLATOR_URL) || process.env.TRANSLATOR_FAKE === '1' || fs.existsSync(path.join(__dirname, 'translator', 'model', 'model.bin')));

const store = createStore({
  db: database.data,
  translate: translatorInstalled,
  slotCount: SLOT_COUNT,
  trashDays: TRASH_DAYS,
  newId,
  mediaExists: (file) => fs.existsSync(path.join(UPLOAD_DIR, path.basename(file))),
  removeMedia: (file) => fs.unlink(path.join(UPLOAD_DIR, path.basename(file)), () => {}),
  onChange: () => {
    saveDb();
    dailyBackup();
  },
});

// 変わった行だけを SQLite に書く（1回の保存は1つのトランザクション）
// 同時に何人が保存しても、Node は1件ずつ順番に処理するので記録は失われない
function saveDb() {
  database.save(store.db);
}

// 起動時の形そろえ（古いデータの直し）と、db.json からの引っ越しをここで保存する
saveDb();
database.finishMigration();

// 1日1回、起動時と書き込み時に自動バックアップ（直近30日分を保持）
function dailyBackup() {
  try {
    database.dailyBackup(localDate());
  } catch (err) {
    console.error('  [!] Backup gagal:', err.message);
  }
}

function newId() {
  return crypto.randomBytes(8).toString('hex');
}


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

// ---------- API ----------

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', 'notes', id?, action?]
  const resource = parts[1];
  const method = req.method;

  if (resource === 'info' && method === 'GET') {
    return sendJson(res, 200, {
      addresses: lanAddresses(),
      port: PORT,
      slots: SLOT_COUNT,
      trashDays: TRASH_DAYS,
      translator: translator.status(),
      database: { type: 'sqlite', sqlite: database.sqliteVersion, node: process.versions.node, sizeBytes: database.sizeBytes() },
    });
  }

  // 写真・動画のアップロード（本文はファイルそのもの）
  if (resource === 'upload' && method === 'POST') {
    const original = decodeURIComponent(String(req.headers['x-filename'] || 'file'));
    let ext = path.extname(original).toLowerCase();
    if (!UPLOAD_EXT.has(ext)) return sendJson(res, 400, { error: 'この種類のファイルは使えません（写真か動画を選んでください）', code: 'badFileType' });
    if (ext === '.jpeg') ext = '.jpg';
    const length = Number(req.headers['content-length'] || 0);
    if (length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'ファイルが大きすぎます（100MBまで）', code: 'fileTooBig' });
    const file = `${Date.now()}-${newId()}${ext}`;
    const target = path.join(UPLOAD_DIR, file);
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
      const type = ['.mp4', '.mov', '.webm', '.m4v', '.3gp'].includes(ext) ? 'video' : 'image';
      sendJson(res, 201, { file, type });
    });
    out.on('error', () => {
      if (!failed) sendJson(res, 500, { error: '保存に失敗しました', code: 'saveFailed' });
    });
    return;
  }

  const body = method === 'POST' || method === 'PUT' ? await readJson(req) : {};
  return sendJson(res, 200, store.handle(method, url.pathname, url.searchParams, body));
}

// ---------- サーバー ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    if (url.pathname.startsWith('/uploads/')) {
      const file = path.basename(decodeURIComponent(url.pathname.slice('/uploads/'.length)));
      return serveFile(req, res, path.join(UPLOAD_DIR, file), { 'Cache-Control': 'max-age=31536000, immutable' });
    }

    // ユニットえらびのページ（どのユニットのサーバーからでも開ける）
    if (url.pathname === '/launcher' || url.pathname === '/launcher/') {
      return serveFile(req, res, path.join(ROOT, 'launcher', 'index.html'), { 'Cache-Control': 'no-cache' });
    }

    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { error: '禁止されています', code: 'forbidden' });
    const longCache = rel.startsWith('/furigana/dict/');
    return serveFile(req, res, filePath, { 'Cache-Control': longCache ? 'max-age=31536000, immutable' : 'no-cache' });
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, err.status || 500, err.status
        ? { error: err.message, code: err.code, params: err.params }
        : { error: 'サーバーでエラーが起きました', code: 'server' });
    }
    if (!err.status) console.error(err);
  }
});

// 家や施設の Wi-Fi でよく使うアドレス（192.168.x.x）を先に出す
function lanAddresses() {
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address)
    .sort((a, b) => rank(a) - rank(b));
}

// 入力画面で写真を追加して「やめる」と、どの記録にも使われない写真が残るので、1日たったら消す
function removeOrphanUploads() {
  const used = new Set(store.db.notes.flatMap((n) => n.media.map((m) => m.file)));
  const dayAgo = Date.now() - 86400000;
  for (const f of fs.readdirSync(UPLOAD_DIR)) {
    if (used.has(f)) continue;
    const full = path.join(UPLOAD_DIR, f);
    try {
      if (fs.statSync(full).mtimeMs < dayAgo) fs.unlinkSync(full);
    } catch {}
  }
}

function housekeeping() {
  try {
    store.purgeExpiredTrash();
    removeOrphanUploads();
  } catch (err) {
    console.error(err);
  }
}

const translator = createTranslator({ store, rootDir: __dirname });
translator.start();
// 終わるときは、受付を止めてからデータベースをきちんと閉じる
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  translator.stop();
  database.close();
  process.exit(0);
}
process.on('exit', () => {
  translator.stop();
  database.close();
});
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown); // Windows でウィンドウを閉じたとき

dailyBackup();
housekeeping();
setInterval(housekeeping, 60 * 60 * 1000);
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
  console.log('  介護日記 サーバーが起動しました');
  console.log('  ───────────────────────────────');
  console.log(`  このパソコン:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  ほかの端末から: http://${ip}:${PORT}`);
  console.log(`  データの保存先: ${database.file}  (SQLite ${database.sqliteVersion})`);
  console.log('  終了するときは このウィンドウを閉じてください');
  console.log('');
});
