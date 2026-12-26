// ご意見ボックス（data/feedback/feedback.db）— アプリへの困りごと・希望・要望を、全ユニットで出し合う場所
// ・だれでも書ける（ユニット・看護師・ケアマネジャー）。名前は出さず「どのユニットか」だけを出す
// ・👍 賛成 / 👎 反対：1つのアカウントに1票（あとで変えられる・取り消せる）。ユニットのアカウントは共有なので「ユニットで1票」
// ・コメント：チャットのように、だれでも何回でも書ける
// ・状態（受付→検討中→承認→対応中→完了、または却下）を変えられるのはケアマネジャーだけ。却下は理由が必要
// ・ルールに合わない投稿・コメントは、ケアマネジャーが「非表示」にできる（消さずに残す）
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {}

const KINDS = ['problem', 'hope', 'wish'];
const STATUSES = ['new', 'review', 'approved', 'doing', 'done', 'rejected'];
const MAX_TITLE = 60;
const MAX_BODY = 2000;
const MAX_COMMENT = 1000;
const KEEP_BACKUPS = 30;

function fail(status, message, code, params) {
  return Object.assign(new Error(message), { status, code, params });
}
const now = () => new Date().toISOString();
const newId = () => crypto.randomBytes(8).toString('hex');
const z = (n) => String(n).padStart(2, '0');
const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);

// unitInfo(id) → { name, color }（ユニットの名前と色。画面に「どこから」を出すため）
function createFeedback({ dataDir, unitInfo = () => null, log = console.log }) {
  if (!DatabaseSync) throw new Error('node:sqlite が使えません');
  const dir = path.join(dataDir, 'feedback');
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(dir, 'feedback.db');
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
      account TEXT NOT NULL, role TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, activity_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new', status_reason TEXT NOT NULL DEFAULT '', status_at TEXT, status_by TEXT,
      hidden_at TEXT, hidden_by TEXT, hidden_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS votes (
      item_id TEXT NOT NULL, account TEXT NOT NULL, value INTEGER NOT NULL, at TEXT NOT NULL,
      PRIMARY KEY (item_id, account)
    );
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL, account TEXT NOT NULL, role TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT '',
      hidden_at TEXT, hidden_by TEXT
    );
    CREATE INDEX IF NOT EXISTS comments_item ON comments (item_id, created_at);
  `);
  const st = {
    items: db.prepare('SELECT * FROM items ORDER BY activity_at DESC'),
    item: db.prepare('SELECT * FROM items WHERE id = ?'),
    addItem: db.prepare('INSERT INTO items (id, kind, title, body, account, role, unit, created_at, activity_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    touch: db.prepare('UPDATE items SET activity_at = ? WHERE id = ?'),
    setStatus: db.prepare('UPDATE items SET status = ?, status_reason = ?, status_at = ?, status_by = ?, activity_at = ? WHERE id = ?'),
    hideItem: db.prepare('UPDATE items SET hidden_at = ?, hidden_by = ?, hidden_reason = ? WHERE id = ?'),
    votesAll: db.prepare('SELECT item_id, account, value FROM votes'),
    votesOf: db.prepare('SELECT account, value FROM votes WHERE item_id = ?'),
    vote: db.prepare('INSERT INTO votes (item_id, account, value, at) VALUES (?, ?, ?, ?) ON CONFLICT(item_id, account) DO UPDATE SET value = excluded.value, at = excluded.at'),
    unvote: db.prepare('DELETE FROM votes WHERE item_id = ? AND account = ?'),
    commentCounts: db.prepare('SELECT item_id, COUNT(*) AS n, MAX(created_at) AS last FROM comments WHERE hidden_at IS NULL AND status = \'\' GROUP BY item_id'),
    comments: db.prepare('SELECT * FROM comments WHERE item_id = ? ORDER BY created_at, rowid'),
    comment: db.prepare('SELECT * FROM comments WHERE id = ?'),
    addComment: db.prepare('INSERT INTO comments (id, item_id, account, role, unit, text, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    hideComment: db.prepare('UPDATE comments SET hidden_at = ?, hidden_by = ? WHERE id = ?'),
  };
  const tx = (fn) => {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  // 毎日1回、まるごとコピー（新しい30日分を残す）
  function dailyBackup() {
    try {
      const target = path.join(backupDir, `feedback-${localDate()}.db`);
      if (!fs.existsSync(target)) db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
      const old = fs.readdirSync(backupDir).filter((f) => /^feedback-.*\.db$/.test(f)).sort();
      while (old.length > KEEP_BACKUPS) fs.unlinkSync(path.join(backupDir, old.shift()));
    } catch (e) {
      log('ご意見ボックスのバックアップに失敗しました: ' + e.message);
    }
  }
  dailyBackup();

  // 「どこから」の表示（名前は出さない）
  function from(row) {
    if (row.role === 'unit') {
      const u = unitInfo(row.unit) || {};
      return { role: 'unit', unit: row.unit, name: u.name || row.unit, color: u.color || '' };
    }
    return { role: row.role, unit: '', name: '', color: '' };
  }
  const isCare = (me) => me.role === 'care';
  const mine = (me, row) => row.account === me.id;

  function itemOut(row, me, votes, counts) {
    const vs = votes.get(row.id) || [];
    const c = counts.get(row.id) || { n: 0, last: null };
    const hidden = Boolean(row.hidden_at);
    const showText = !hidden || isCare(me);
    return {
      id: row.id,
      kind: row.kind,
      title: showText ? row.title : '',
      body: showText ? row.body : '',
      from: from(row),
      mine: mine(me, row),
      createdAt: row.created_at,
      activityAt: row.activity_at,
      lastCommentAt: c.last,
      status: row.status,
      statusReason: row.status_reason,
      statusAt: row.status_at,
      up: vs.filter((v) => v.value > 0).length,
      down: vs.filter((v) => v.value < 0).length,
      myVote: (vs.find((v) => v.account === me.id) || {}).value || 0,
      comments: c.n,
      hidden,
      hiddenReason: hidden && isCare(me) ? row.hidden_reason : '',
    };
  }

  function list(me) {
    const votes = new Map();
    for (const v of st.votesAll.all()) {
      if (!votes.has(v.item_id)) votes.set(v.item_id, []);
      votes.get(v.item_id).push(v);
    }
    const counts = new Map(st.commentCounts.all().map((r) => [r.item_id, { n: r.n, last: r.last }]));
    // 非表示の投稿：ケアマネジャーにだけ見える（ほかの人には出さない）
    const items = st.items.all().filter((r) => !r.hidden_at || isCare(me)).map((r) => itemOut(r, me, votes, counts));
    const open = items.filter((i) => !i.hidden && !['done', 'rejected'].includes(i.status));
    return { items, newCount: items.filter((i) => !i.hidden && i.status === 'new').length, openCount: open.length };
  }

  function getRow(id, me) {
    const row = st.item.get(String(id || ''));
    if (!row || (row.hidden_at && !isCare(me))) throw fail(404, '見つかりません', 'notFound');
    return row;
  }

  function detail(id, me) {
    const row = getRow(id, me);
    const votes = new Map([[row.id, st.votesOf.all(row.id).map((v) => ({ ...v, item_id: row.id }))]]);
    const all = st.comments.all(row.id);
    const counts = new Map([[row.id, { n: all.filter((c) => !c.hidden_at && !c.status).length, last: null }]]);
    const item = itemOut(row, me, votes, counts);
    // 非表示のコメントは、ほかの人には「非表示になりました」だけを出す（中身は送らない）
    item.thread = all.map((c) => ({
        id: c.id,
        from: from(c),
        mine: mine(me, c),
        text: c.hidden_at && !isCare(me) ? '' : c.text,
        at: c.created_at,
        status: c.status, // 状態を変えたときの知らせ（空でなければ、チャットの真ん中に出す）
      hidden: Boolean(c.hidden_at),
    }));
    return item;
  }

  function create(me, body) {
    const kind = String(body.kind || '');
    if (!KINDS.includes(kind)) throw fail(400, '種類をえらんでください', 'fbKind');
    const title = clean(body.title, MAX_TITLE).replace(/\n/g, ' ');
    if (!title) throw fail(400, '題名を書いてください', 'fbTitle');
    const text = clean(body.body, MAX_BODY);
    const id = newId();
    const at = now();
    st.addItem.run(id, kind, title, text, me.id, me.role, me.role === 'unit' ? me.unit || '' : '', at, at);
    return detail(id, me);
  }

  function vote(me, id, value) {
    const row = getRow(id, me);
    if (row.hidden_at) throw fail(400, '非表示の投稿です', 'fbHidden');
    const v = Number(value);
    if (v === 0) st.unvote.run(row.id, me.id);
    else if (v === 1 || v === -1) st.vote.run(row.id, me.id, v, now());
    else throw fail(400, '正しくありません', 'badRequest');
    return detail(row.id, me);
  }

  function comment(me, id, text) {
    const row = getRow(id, me);
    if (row.hidden_at) throw fail(400, '非表示の投稿です', 'fbHidden');
    const t = clean(text, MAX_COMMENT);
    if (!t) throw fail(400, 'コメントを書いてください', 'fbEmpty');
    const at = now();
    tx(() => {
      st.addComment.run(newId(), row.id, me.id, me.role, me.role === 'unit' ? me.unit || '' : '', t, at, '');
      st.touch.run(at, row.id);
    });
    return detail(row.id, me);
  }

  // ケアマネジャーだけ：状態を変える（却下は理由が必要）。チャットにも知らせを残す
  function setStatus(me, id, status, reason) {
    if (!isCare(me)) throw fail(403, 'ケアマネジャーのアカウントだけが使えます', 'careOnly');
    const row = getRow(id, me);
    if (!STATUSES.includes(status)) throw fail(400, '正しくありません', 'badRequest');
    const why = clean(reason, MAX_COMMENT);
    if (status === 'rejected' && !why) throw fail(400, '却下の理由を書いてください', 'fbReason');
    if (status === row.status && why === row.status_reason) return detail(row.id, me);
    const at = now();
    tx(() => {
      st.setStatus.run(status, why, at, me.id, at, row.id);
      st.addComment.run(newId(), row.id, me.id, me.role, '', why, at, status);
    });
    return detail(row.id, me);
  }

  // ケアマネジャーだけ：投稿・コメントを非表示にする／もどす（消さない）
  function hideItem(me, id, hide, reason) {
    if (!isCare(me)) throw fail(403, 'ケアマネジャーのアカウントだけが使えます', 'careOnly');
    const row = getRow(id, me);
    if (hide) st.hideItem.run(now(), me.id, clean(reason, 200), row.id);
    else st.hideItem.run(null, null, '', row.id);
    return detail(row.id, me);
  }
  function hideComment(me, cid, hide) {
    if (!isCare(me)) throw fail(403, 'ケアマネジャーのアカウントだけが使えます', 'careOnly');
    const c = st.comment.get(String(cid || ''));
    if (!c || c.status) throw fail(404, '見つかりません', 'notFound');
    if (hide) st.hideComment.run(now(), me.id, c.id);
    else st.hideComment.run(null, null, c.id);
    return detail(c.item_id, me);
  }

  // /api/feedback/...  の受け口（parts は /api/feedback のあと）
  function handle(method, parts, body, me) {
    const [id, action, sub] = parts;
    if (!id && method === 'GET') return list(me);
    if (!id && method === 'POST') return create(me, body);
    if (id && !action && method === 'GET') return detail(id, me);
    if (action === 'vote' && method === 'PUT') return vote(me, id, body.value);
    if (action === 'comments' && !sub && method === 'POST') return comment(me, id, body.text);
    if (action === 'status' && method === 'PUT') return setStatus(me, id, String(body.status || ''), body.reason);
    if (action === 'hide' && method === 'PUT') return hideItem(me, id, Boolean(body.hidden), body.reason);
    if (action === 'comments' && sub && method === 'PUT') return hideComment(me, sub, Boolean(body.hidden));
    throw fail(404, '見つかりません', 'notFound');
  }

  return { handle, list, detail, dailyBackup, close: () => db.close(), file };
}

module.exports = { createFeedback, KINDS, STATUSES };
