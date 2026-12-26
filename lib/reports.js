// 月次報告・年度報告（data/reports/）— ケアマネジャーだけが見る
// ・月次：毎月1日に、前の月の分を自動で作る（サーバーが止まっていた月は、起動したときに作る）
// ・年度：4月1日に、前の年度（4月〜3月）の分を、12か月の月次報告の数から作る
// ・作った時点の数（snapshot）をそのまま残す。「作り直す」と新しい版ができ、前の版も残る。消さない
// ・PDF はパソコンの Edge / Chrome / Chromium を画面なしで動かして作る。なければ HTML だけ
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const z = (n) => String(n).padStart(2, '0');
const MONTH_RE = /^\d{4}-\d{2}$/;
const YEAR_RE = /^\d{4}$/;
function fail(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nowLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
};
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}`;
};
function addMonth(m, k) {
  let [y, mo] = m.split('-').map(Number);
  mo += k;
  while (mo > 12) (mo -= 12), (y += 1);
  while (mo < 1) (mo += 12), (y -= 1);
  return `${y}-${z(mo)}`;
}
const monthEnd = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return `${m}-${z(new Date(Date.UTC(y, mo, 0)).getUTCDate())}`;
};
const localDay = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? String(iso).slice(0, 10) : `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
// 年度：4月〜翌年3月（2026年度＝2026-04〜2027-03）
const nendoMonths = (y) => Array.from({ length: 12 }, (_, i) => addMonth(`${y}-04`, i));
const nendoOf = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo >= 4 ? y : y - 1;
};
const jaMonth = (m) => `${Number(m.slice(0, 4))}年${Number(m.slice(5))}月`;

// PDF を作るブラウザ（Windows は Edge が入っている）
function findBrowser() {
  const env = process.env.KAIGO_PDF_BROWSER;
  if (env) return fs.existsSync(env) ? env : null;
  const list =
    process.platform === 'win32'
      ? [
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
        ]
      : process.platform === 'darwin'
      ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
      : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/snap/bin/chromium'];
  return list.find((f) => f && fs.existsSync(f)) || null;
}

// units: Map（id → unit）、archive：退所者（data/archive）
function createReports({ dataDir, units, archive, visitRe, log = console.log }) {
  const dir = path.join(dataDir, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const sql = new DatabaseSync(path.join(dir, 'reports.db'));
  sql.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, period TEXT NOT NULL, version INTEGER NOT NULL,
      created_at TEXT NOT NULL, trigger TEXT NOT NULL, created_by TEXT, status TEXT NOT NULL,
      pdf_file TEXT, html_file TEXT, snapshot TEXT, read_at TEXT, read_by TEXT, error TEXT);
    CREATE INDEX IF NOT EXISTS reports_period ON reports(kind, period, version);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);
  const getMeta = (k) => {
    const r = sql.prepare('SELECT value FROM meta WHERE key = ?').get(k);
    return r ? r.value : null;
  };
  // はじめて動いた月から、自動で作る（それより前の月は、ケアマネジャーが「作る」を押したときだけ）
  if (!getMeta('startMonth')) sql.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('startMonth', thisMonth());
  const startMonth = getMeta('startMonth');

  const row = (r) => (r ? { ...r } : null);
  const latest = (kind, period) => row(sql.prepare("SELECT * FROM reports WHERE kind = ? AND period = ? AND status != 'error' ORDER BY version DESC LIMIT 1").get(kind, period));
  const anyFor = (kind, period) => row(sql.prepare('SELECT * FROM reports WHERE kind = ? AND period = ? ORDER BY version DESC LIMIT 1').get(kind, period));

  // ---------- 数える（作った時点の数を snapshot として残す） ----------
  const unitName = (u) => u.store.db.settings.unitName || u.cfg.name;
  const photosOf = (n) => (n.media || []).length + (n.mediaRemoved || 0);

  function monthSnapshot(month) {
    const from = `${month}-01`;
    const to = monthEnd(month);
    const out = { kind: 'month', month, generatedAt: nowLocal(), total: { residents: 0, discharged: 0, notes: 0, important: 0, incidents: 0, hiyari: 0, jiko: 0, visits: 0, events: 0, photos: 0 }, units: [] };
    const gone = archive.db.patients;
    for (const u of units.values()) {
      const isInc = u.store.isIncident;
      const kind = u.store.incidentKind;
      // その月にいた人：入所中の人（月末までに登録）＋その月より後に退所した人
      // （その月の記録がある人は、登録日にかかわらず入れる：前のデータを取りこんだときなど）
      const inMonth = (n) => !n.deletedAt && n.date >= from && n.date <= to;
      const wrote = new Set([...u.store.db.notes, ...archive.db.notes].filter(inMonth).map((n) => n.patientId));
      const people = [];
      for (const p of u.store.db.patients) {
        if (p.deletedAt) continue;
        if (p.createdAt && localDay(p.createdAt) > to && !wrote.has(p.id)) continue;
        people.push({ p, arch: false, discharged: false });
      }
      for (const p of gone) {
        if (p.fromUnit !== u.id) continue;
        const day = localDay(p.dischargedAt);
        if (day < from && !wrote.has(p.id)) continue;
        if (p.createdAt && localDay(p.createdAt) > to && !wrote.has(p.id)) continue;
        people.push({ p, arch: true, discharged: day >= from && day <= to, dischargedOn: day >= from && day <= to ? day : '' });
      }
      people.sort((a, b) => (a.discharged - b.discharged) || ((a.p.slot || a.p.fromSlot || 99) - (b.p.slot || b.p.fromSlot || 99)));

      const unitNotes = u.store.db.notes.filter(inMonth);
      const archIds = new Set(people.filter((x) => x.arch).map((x) => x.p.id));
      const archNotes = archive.db.notes.filter((n) => inMonth(n) && archIds.has(n.patientId));
      const all = [...unitNotes, ...archNotes];
      const evs = [...u.store.eventsBetween(from, to), ...u.store.eventsBetween(from, to, archive.db.events.filter((e) => archIds.has(e.patientId)))];
      const byCategory = {};
      for (const n of all) byCategory[n.category] = (byCategory[n.category] || 0) + 1;
      const perResident = people.map(({ p, discharged, dischargedOn }) => {
        const mine = all.filter((n) => n.patientId === p.id);
        return {
          id: p.id,
          name: p.name,
          room: p.room || '',
          discharged,
          dischargedOn: dischargedOn || '',
          notes: mine.length,
          important: mine.filter((n) => n.important).length,
          incidents: mine.filter(isInc).length,
          hiyari: mine.filter((n) => kind(n) === 'hiyari').length,
          jiko: mine.filter((n) => kind(n) === 'jiko').length,
          visits: evs.filter((e) => e.patientId === p.id && visitRe.test(e.title)).length,
          photos: mine.reduce((s, n) => s + photosOf(n), 0),
        };
      });
      const shared = all.filter((n) => !n.patientId);
      const unit = {
        id: u.id,
        name: unitName(u),
        color: u.cfg.color,
        residents: people.length,
        discharged: people.filter((x) => x.discharged).length,
        notes: all.length,
        important: all.filter((n) => n.important).length,
        incidents: all.filter(isInc).length,
        hiyari: all.filter((n) => kind(n) === 'hiyari').length,
        jiko: all.filter((n) => kind(n) === 'jiko').length,
        visits: evs.filter((e) => visitRe.test(e.title)).length,
        events: evs.length,
        photos: all.reduce((s, n) => s + photosOf(n), 0),
        shared: shared.length,
        byCategory,
        perResident,
      };
      out.units.push(unit);
      for (const k of Object.keys(out.total)) out.total[k] += unit[k] || 0;
    }
    // 前の月とくらべる（前の月の報告があれば、その数。なければ今の記録から数える）
    const prev = latest('month', addMonth(month, -1));
    out.prev = prev && prev.snapshot ? JSON.parse(prev.snapshot).total : null;
    return out;
  }

  function yearSnapshot(y) {
    const months = nendoMonths(y);
    const snaps = months.map((m) => {
      const r = latest('month', m);
      return r && r.snapshot ? JSON.parse(r.snapshot) : null;
    });
    const out = { kind: 'year', year: y, months, generatedAt: nowLocal(), have: snaps.map(Boolean), monthly: [], units: [] };
    const keys = ['residents', 'discharged', 'notes', 'important', 'incidents', 'hiyari', 'jiko', 'visits', 'events', 'photos'];
    // ヒヤリハットと事故を分けたのは2026年12月から。それより前の月次報告は「ヒヤリ・事故」1つの数だけなので、
    // その月のヒヤリハット・事故だけは、いまの記録から数えなおして入れる（ほかの数は月次報告のまま）
    out.recounted = [];
    snaps.forEach((s, i) => {
      if (!s || s.total.hiyari !== undefined) return;
      const live = monthSnapshot(months[i]);
      s.total.hiyari = live.total.hiyari;
      s.total.jiko = live.total.jiko;
      for (const um of s.units) {
        const lu = live.units.find((x) => x.id === um.id);
        um.hiyari = lu ? lu.hiyari : 0;
        um.jiko = lu ? lu.jiko : 0;
        for (const r of um.perResident || []) {
          const lr = lu && lu.perResident.find((x) => x.id === r.id);
          r.hiyari = lr ? lr.hiyari : 0;
          r.jiko = lr ? lr.jiko : 0;
        }
      }
      out.recounted.push(months[i]);
    });
    out.split = true;
    out.monthly = snaps.map((s) => (s ? s.total : null));
    out.total = Object.fromEntries(keys.map((k) => [k, k === 'residents' ? null : snaps.reduce((t, s) => t + (s ? s.total[k] || 0 : 0), 0)]));
    for (const u of units.values()) {
      const perMonth = snaps.map((s) => (s ? s.units.find((x) => x.id === u.id) || null : null));
      const people = new Map();
      perMonth.forEach((um, i) => {
        if (!um) return;
        for (const r of um.perResident) {
          const e = people.get(r.id) || { id: r.id, name: r.name, room: r.room, months: Array(12).fill(null), important: 0, incidents: 0, hiyari: 0, jiko: 0, visits: 0, notes: 0, discharged: '' };
          e.name = r.name;
          e.months[i] = r.notes;
          e.notes += r.notes;
          e.important += r.important;
          e.incidents += r.incidents;
          e.hiyari += r.hiyari || 0;
          e.jiko += r.jiko || 0;
          e.visits += r.visits;
          if (r.discharged) e.discharged = r.dischargedOn || months[i];
          people.set(r.id, e);
        }
      });
      const sum = (k) => perMonth.reduce((t, um) => t + (um ? um[k] || 0 : 0), 0);
      out.units.push({
        id: u.id,
        name: unitName(u),
        color: u.cfg.color,
        monthNotes: perMonth.map((um) => (um ? um.notes : null)),
        notes: sum('notes'),
        important: sum('important'),
        incidents: sum('incidents'),
        hiyari: sum('hiyari'),
        jiko: sum('jiko'),
        visits: sum('visits'),
        photos: sum('photos'),
        discharged: sum('discharged'),
        people: [...people.values()],
      });
    }
    return out;
  }

  // ---------- 印刷用の HTML（A4 横）。画面で開くときは、PDF を見るように 灰色の上に 白い紙をならべ、上に「印刷」のボタンを出す ----------
  const CSS = `@page{size:A4 landscape;margin:0}*{box-sizing:border-box}
  body{margin:0;font-family:"Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Sans","Noto Sans CJK JP","Noto Sans JP",sans-serif;color:#1d2430;font-size:10.5pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .page{width:297mm;height:210mm;padding:10mm 12mm 7mm;display:flex;flex-direction:column;gap:4mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}
  .page:last-of-type{page-break-after:auto;break-after:auto}
  .hd{display:flex;align-items:flex-end;justify-content:space-between;gap:8mm;padding-bottom:3mm;border-bottom:1.2mm solid var(--c,#1565c0)}
  .hd .kicker{font-size:9.5pt;font-weight:700;color:#5b6676;letter-spacing:.04em}
  .hd h1{margin:1mm 0 0;font-size:21pt;line-height:1.15}.hd h1 small{font-size:12pt;font-weight:700;color:#5b6676;margin-left:3mm}
  .hd .side{text-align:right;font-size:9pt;color:#5b6676;line-height:1.5;white-space:nowrap}
  .dot{display:inline-block;width:3.2mm;height:3.2mm;border-radius:50%;background:var(--c,#999);margin-right:2mm;vertical-align:-.3mm}
  .tiles{display:grid;grid-template-columns:repeat(7,1fr);gap:3mm}
  .tile{border:1px solid #d5dbe5;border-radius:2.5mm;padding:2.5mm 3.5mm;background:#f7f9fc}
  .tile small{display:block;font-size:8.5pt;color:#5b6676;font-weight:700}.tile b{display:block;font-size:19pt;line-height:1.2}
  .tile .d{font-size:8pt;color:#5b6676}.tile.warn{background:#fff4f4;border-color:#f3c3c3}.tile.warn b{color:#b71c1c}
  .up{color:#b71c1c}.down{color:#1b5e20}
  table{border-collapse:separate;border-spacing:0;width:100%;table-layout:fixed;font-size:10pt}
  th{background:#eaf0f8;color:#2a3546;font-weight:700;font-size:9pt;padding:2mm 2mm;text-align:center;white-space:nowrap;border-bottom:1px solid #c5cfdd}
  th:first-child{border-top-left-radius:2mm}th:last-child{border-top-right-radius:2mm}
  td{padding:1.6mm 2mm;text-align:center;border-bottom:1px solid #e3e8ef;font-variant-numeric:tabular-nums}
  tbody tr:nth-child(even) td{background:#fafbfd}
  td.l,th.l{text-align:left}td.name{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  td.z{color:#a3acb9}td.hot{color:#b71c1c;font-weight:800}
  tr.sum td{font-weight:800;background:#eef2f7 !important;border-top:2px solid #9aa7b8;border-bottom:none}
  .gone{display:inline-block;margin-left:2mm;padding:0 1.6mm;border-radius:1.5mm;background:#fff1e0;color:#8a4b00;font-size:8pt;font-weight:700}
  .stats{display:flex;flex-wrap:wrap;gap:2mm}.stats span{padding:1mm 3mm;border-radius:10mm;background:#f1f4f8;font-size:9.5pt;font-weight:700}
  .stats span.warn{background:#fff1f1;color:#b71c1c}
  .cats{display:flex;flex-wrap:wrap;gap:1.6mm;align-items:center;font-size:8.8pt}.cats b{margin-right:1mm}
  .cats span{padding:.6mm 2.4mm;border:1px solid #d5dbe5;border-radius:10mm;background:#fff}
  .note{color:#5b6676;font-size:8.5pt;margin:0}
  .ft{margin-top:auto;display:flex;justify-content:space-between;font-size:8pt;color:#7b8594;border-top:1px solid #e3e8ef;padding-top:2mm}
  .yr th,.yr td{padding-left:1mm;padding-right:1mm}.yr td{font-size:9.2pt}
  .bar{display:none}
  @media screen{
    body{background:#5a5f66}
    .sheets{padding:76px 0 30px}
    .page{margin:0 auto 18px;box-shadow:0 3px 14px rgba(0,0,0,.35)}
    .bar{display:flex;position:fixed;top:0;left:0;right:0;z-index:5;align-items:center;gap:10px;padding:10px 16px;background:#2f3439;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.3)}
    .bar .t{flex:1;font-weight:800;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bar a,.bar button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px;border:0;border-radius:10px;background:#4a5057;color:#fff;font:inherit;font-size:16px;font-weight:800;text-decoration:none;cursor:pointer;white-space:nowrap}
    .bar .pr{background:#2e7d32}
  }
  @media print{.bar{display:none!important}.sheets{padding:0}}`;
  const diff = (a, b) => (b == null ? '' : a - b > 0 ? `<span class="d up">前月比 +${a - b}</span>` : a - b < 0 ? `<span class="d down">前月比 ${a - b}</span>` : '<span class="d">前月と同じ</span>');
  const num = (v, hot) => (v == null ? '<td class="z">—</td>' : v === 0 ? '<td class="z">0</td>' : `<td${hot ? ' class="hot"' : ''}>${v}</td>`);
  // ヒヤリハットと事故：分けて数えた報告（2026年12月から）は2列、前の報告は「ヒヤリ・事故」1列
  const incTh = (sp) => (sp ? '<th>ヒヤリハット</th><th>事故</th>' : '<th>ヒヤリ・事故</th>');
  const incTd = (o, sp) => (sp ? num(o.hiyari, true) + num(o.jiko, true) : num(o.incidents, true));
  const incSum = (o, sp) => (sp ? `<td>${o.hiyari}</td><td>${o.jiko}</td>` : `<td>${o.incidents}</td>`);
  const footer = (label, i, n) => `<div class="ft"><span>📒 介護日記（8ユニット版）　${esc(label)}</span><span>${i} / ${n}</span></div>`;

  // 画面で開くときの外側（上のボタン）。ファイルに保存する HTML（PDF の元）には付けない
  function wrap(title, body, screen) {
    const bar = screen
      ? `<div class="bar"><span class="t">${esc(title)}</span><button type="button" class="pr" onclick="window.print()">🖨 印刷する</button>${screen.pdfUrl ? `<a href="${esc(screen.pdfUrl)}" target="_blank" rel="noopener">⬇ PDF</a>` : ''}<button type="button" onclick="window.close();setTimeout(function(){location.href='/care.html'},150)">✕ 閉じる</button></div>`
      : '';
    // 細い画面では、紙をそのまま小さくして全体を見せる（印刷のときは元の大きさ）
    const fit = screen
      ? `<script>(function(){var s=document.querySelector('.zoom');function f(){var w=Math.min(1,(window.innerWidth-16)/1123);s.style.zoom=w<1?w:''}f();window.addEventListener('resize',f);window.addEventListener('beforeprint',function(){s.style.zoom=''});window.addEventListener('afterprint',f)})();</script>`
      : '';
    return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>${bar}<div class="sheets"><div class="zoom">${body}</div></div>${fit}</body></html>`;
  }

  function monthHtml(s, screen) {
    const t = s.total;
    const p = s.prev || {};
    const n = 1 + s.units.length;
    const label = `月次報告 ${jaMonth(s.month)}`;
    const sp = t.hiyari !== undefined;
    const tile = (lab, k, warn) => `<div class="tile${warn && t[k] ? ' warn' : ''}"><small>${lab}</small><b>${t[k]}</b>${s.prev ? diff(t[k], p[k]) : '<span class="d">&nbsp;</span>'}</div>`;
    let h = `<section class="page"><div class="hd"><div><div class="kicker">月次報告　｜　施設全体のまとめ</div><h1>${jaMonth(s.month)}</h1></div>
      <div class="side">作成：${esc(s.generatedAt)}<br>数は作成した時点のものです</div></div>
    <div class="tiles" style="grid-template-columns:repeat(${sp ? 8 : 7},1fr)">${tile('利用者（月内）', 'residents')}${tile('記録', 'notes')}${tile('重要', 'important')}${sp ? tile('ヒヤリハット', 'hiyari', true) + tile('事故', 'jiko', true) : tile('ヒヤリ・事故', 'incidents', true)}${tile('受診（予定）', 'visits')}${tile('写真・動画', 'photos')}${tile('退所', 'discharged')}</div>
    <table><thead><tr><th class="l" style="width:18%">ユニット</th><th>利用者</th><th>記録</th><th>重要</th>${incTh(sp)}<th>受診</th><th>予定</th><th>写真・動画</th><th>退所</th></tr></thead><tbody>`;
    for (const u of s.units) h += `<tr style="--c:${esc(u.color)}"><td class="l name"><span class="dot"></span>${esc(u.name)}</td>${num(u.residents)}${num(u.notes)}${num(u.important)}${incTd(u, sp)}${num(u.visits)}${num(u.events)}${num(u.photos)}${num(u.discharged)}</tr>`;
    h += `<tr class="sum"><td class="l">合計</td><td>${t.residents}</td><td>${t.notes}</td><td>${t.important}</td>${incSum(t, sp)}<td>${t.visits}</td><td>${t.events}</td><td>${t.photos}</td><td>${t.discharged}</td></tr></tbody></table>
    <p class="note">※ 受診はカレンダーの予定（受診・病院・通院・歯科など）の数です。看護師のページの記録はふくみません。くわしい内容は、アプリの各利用者の記録で確認してください。</p>
    ${footer(label, 1, n)}</section>`;
    s.units.forEach((u, i) => {
      const cats = Object.entries(u.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(k)} ${v}</span>`).join('');
      h += `<section class="page" style="--c:${esc(u.color)}"><div class="hd"><div><div class="kicker">月次報告　｜　ユニット</div><h1><span class="dot"></span>${esc(u.name)}<small>${jaMonth(s.month)}</small></h1></div>
        <div class="side">作成：${esc(s.generatedAt)}</div></div>
      <div class="stats"><span>利用者 ${u.residents}名</span><span>記録 ${u.notes}件</span><span>重要 ${u.important}</span>${sp ? `<span class="${u.hiyari ? 'warn' : ''}">ヒヤリハット ${u.hiyari}</span><span class="${u.jiko ? 'warn' : ''}">事故 ${u.jiko}</span>` : `<span class="${u.incidents ? 'warn' : ''}">ヒヤリ・事故 ${u.incidents}</span>`}<span>受診 ${u.visits}</span><span>写真・動画 ${u.photos}</span>${u.discharged ? `<span>退所 ${u.discharged}名</span>` : ''}${u.shared ? `<span>全体・共有の記録 ${u.shared}件</span>` : ''}</div>
      <table><thead><tr><th class="l" style="width:30%">利用者</th><th class="l" style="width:10%">居室</th><th>記録</th><th>重要</th>${incTh(sp)}<th>受診</th><th>写真・動画</th></tr></thead><tbody>`;
      for (const r of u.perResident) h += `<tr><td class="l name">${esc(r.name)} 様${r.discharged ? `<span class="gone">退所 ${esc(r.dischargedOn.slice(5).replace('-', '/'))}</span>` : ''}</td><td class="l">${esc(r.room)}</td>${num(r.notes)}${num(r.important)}${incTd(r, sp)}${num(r.visits)}${num(r.photos)}</tr>`;
      if (!u.perResident.length) h += `<tr><td class="l" colspan="${sp ? 8 : 7}">この月の利用者はいません</td></tr>`;
      h += `<tr class="sum"><td class="l" colspan="2">ユニット合計</td><td>${u.notes}</td><td>${u.important}</td>${incSum(u, sp)}<td>${u.visits}</td><td>${u.photos}</td></tr></tbody></table>
      <div class="cats"><b>記録の種類</b>${cats || '<span>なし</span>'}</div>
      ${footer(label, i + 2, n)}</section>`;
    });
    return wrap(label, h, screen);
  }

  function yearHtml(s, screen) {
    const head = s.months.map((m) => `<th>${Number(m.slice(5))}月</th>`).join('');
    const missing = s.months.filter((m, i) => !s.have[i]).map(jaMonth);
    const n = 1 + s.units.length;
    const label = `年度報告 ${s.year}年度`;
    const sp = Boolean(s.split);
    const row = (lab, k, hot) => `<tr><td class="l name">${lab}</td>${s.monthly.map((t) => num(t ? t[k] : null, hot)).join('')}<td><b>${k === 'residents' ? '' : s.total[k]}</b></td></tr>`;
    let h = `<section class="page"><div class="hd"><div><div class="kicker">年度報告　｜　施設全体のまとめ</div><h1>${s.year}年度<small>${s.year}年4月〜${s.year + 1}年3月</small></h1></div>
      <div class="side">作成：${esc(s.generatedAt)}<br>月次報告の数から作成</div></div>
    ${missing.length ? `<p class="note">※ 月次報告がない月：${missing.join('、')}（「—」で表示）</p>` : ''}
    ${(s.recounted || []).length ? `<p class="note">※ ${s.recounted.map(jaMonth).join('、')}の月次報告は「ヒヤリ・事故」を分けていなかったため、ヒヤリハット・事故の数だけ、いまの記録から数えなおしています。</p>` : ''}
    <table class="yr"><thead><tr><th class="l" style="width:13%">項目</th>${head}<th>年度計</th></tr></thead><tbody>${row('利用者', 'residents')}${row('記録', 'notes')}${row('重要', 'important')}${sp ? row('ヒヤリハット', 'hiyari', true) + row('事故', 'jiko', true) : row('ヒヤリ・事故', 'incidents', true)}${row('受診', 'visits')}${row('写真・動画', 'photos')}${row('退所', 'discharged')}</tbody></table>
    <table><thead><tr><th class="l" style="width:20%">ユニット</th><th>記録</th><th>重要</th>${incTh(sp)}<th>受診</th><th>写真・動画</th><th>退所</th></tr></thead><tbody>`;
    for (const u of s.units) h += `<tr style="--c:${esc(u.color)}"><td class="l name"><span class="dot"></span>${esc(u.name)}</td>${num(u.notes)}${num(u.important)}${incTd(u, sp)}${num(u.visits)}${num(u.photos)}${num(u.discharged)}</tr>`;
    h += `<tr class="sum"><td class="l">合計</td><td>${s.total.notes}</td><td>${s.total.important}</td>${incSum(s.total, sp)}<td>${s.total.visits}</td><td>${s.total.photos}</td><td>${s.total.discharged}</td></tr></tbody></table>
    ${footer(label, 1, n)}</section>`;
    s.units.forEach((u, i) => {
      h += `<section class="page" style="--c:${esc(u.color)}"><div class="hd"><div><div class="kicker">年度報告　｜　ユニット</div><h1><span class="dot"></span>${esc(u.name)}<small>${s.year}年度</small></h1></div>
        <div class="side">利用者ごとの記録の数（月ごと）と年度の合計</div></div>
      <table class="yr"><thead><tr><th class="l" style="width:18%">利用者</th>${head}<th>記録計</th><th>重要</th>${sp ? '<th>ヒヤリ</th><th>事故</th>' : '<th>ヒヤリ<br>事故</th>'}<th>受診</th></tr></thead><tbody>`;
      for (const r of u.people) h += `<tr><td class="l name">${esc(r.name)} 様${r.discharged ? '<span class="gone">退所</span>' : ''}</td>${r.months.map((v) => num(v)).join('')}<td><b>${r.notes}</b></td>${num(r.important)}${incTd(r, sp)}${num(r.visits)}</tr>`;
      if (!u.people.length) h += `<tr><td class="l" colspan="${sp ? 18 : 17}">記録がありません</td></tr>`;
      h += `<tr class="sum"><td class="l">ユニット計</td>${u.monthNotes.map((v) => `<td>${v == null ? '—' : v}</td>`).join('')}<td>${u.notes}</td><td>${u.important}</td>${incSum(u, sp)}<td>${u.visits}</td></tr></tbody></table>
      ${footer(label, i + 2, n)}</section>`;
    });
    return wrap(label, h, screen);
  }

  // 画面で開く（作った時点の数から、今のデザインで書く。印刷ボタンつき）
  function viewHtml(id) {
    const r = row(sql.prepare('SELECT * FROM reports WHERE id = ?').get(Number(id)));
    if (!r || !r.snapshot) throw fail(404, '報告が見つかりません', 'notFound');
    const s = JSON.parse(r.snapshot);
    const screen = { pdfUrl: r.pdf_file ? `/api/care/reports/${r.id}/file` : '' };
    return r.kind === 'month' ? monthHtml(s, screen) : yearHtml(s, screen);
  }

  // ---------- PDF ----------
  function toPdf(htmlFile, pdfFile) {
    const browser = findBrowser();
    if (!browser) return Promise.resolve('noBrowser');
    const profile = path.join(os.tmpdir(), `kaigo-pdf-${process.pid}`);
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', `--user-data-dir=${profile}`, '--no-pdf-header-footer', `--print-to-pdf=${pdfFile}`, 'file:///' + htmlFile.replace(/\\/g, '/').replace(/^\//, '')];
    if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
    return new Promise((resolve) => {
      execFile(browser, args, { timeout: 120000, windowsHide: true }, (err) => {
        if (fs.existsSync(pdfFile) && fs.statSync(pdfFile).size > 0) return resolve('ok');
        resolve(err ? `pdfFailed: ${err.message.split('\n')[0]}` : 'pdfFailed');
      });
    });
  }

  // ---------- 作る ----------
  let busy = Promise.resolve();
  function make(kind, period, trigger, me) {
    const job = busy.then(async () => {
      const prev = anyFor(kind, period);
      const version = prev ? prev.version + 1 : 1;
      const folder = path.join(dir, kind === 'month' ? period : `nendo-${period}`);
      fs.mkdirSync(folder, { recursive: true });
      const base = kind === 'month' ? `monthly-${period}-v${version}` : `nendo-${period}-v${version}`;
      const htmlFile = path.join(folder, `${base}.html`);
      const pdfFile = path.join(folder, `${base}.pdf`);
      let snap = null;
      let status = 'ok';
      let error = null;
      try {
        snap = kind === 'month' ? monthSnapshot(period) : yearSnapshot(Number(period));
        fs.writeFileSync(htmlFile, kind === 'month' ? monthHtml(snap) : yearHtml(snap));
        const r = await toPdf(htmlFile, pdfFile);
        if (r !== 'ok') {
          status = 'html_only';
          error = r;
        }
      } catch (err) {
        status = 'error';
        error = err.message;
        log(`  [!] laporan ${period} gagal: ${err.message}`);
      }
      const rel = (f) => (fs.existsSync(f) ? path.relative(dir, f) : null);
      const info = sql
        .prepare('INSERT INTO reports (kind, period, version, created_at, trigger, created_by, status, pdf_file, html_file, snapshot, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(kind, period, version, nowLocal(), trigger, me ? me.name : '自動', status, status === 'ok' ? rel(pdfFile) : null, rel(htmlFile), snap ? JSON.stringify(snap) : null, error);
      if (status !== 'error') log(`  Laporan ${kind === 'month' ? 'bulanan' : 'tahunan'} ${period} v${version} dibuat${status === 'ok' ? ' (PDF)' : ' (HTML saja: browser untuk PDF tidak ditemukan)'}.`);
      return view(row(sql.prepare('SELECT * FROM reports WHERE id = ?').get(info.lastInsertRowid)));
    });
    busy = job.catch(() => {});
    return job;
  }

  // 1日・4月1日の自動作成（止まっていた月も、さかのぼって作る）
  async function autoRun() {
    const cur = thisMonth();
    for (let m = startMonth; m < cur; m = addMonth(m, 1)) if (!anyFor('month', m)) await make('month', m, 'auto');
    // 年度：その年度の3月が終わったら（4月1日から）。月次報告が1つもない年度は作らない
    const lastDone = nendoOf(cur) - 1;
    for (let y = nendoOf(startMonth); y <= lastDone; y++) {
      if (anyFor('year', String(y))) continue;
      if (nendoMonths(y).some((m) => latest('month', m))) await make('year', String(y), 'auto');
    }
  }

  // ---------- 画面用 ----------
  function view(r) {
    const s = r.snapshot ? JSON.parse(r.snapshot) : null;
    return {
      id: r.id,
      kind: r.kind,
      period: r.period,
      version: r.version,
      createdAt: r.created_at,
      trigger: r.trigger,
      createdBy: r.created_by,
      status: r.status,
      hasPdf: Boolean(r.pdf_file),
      hasHtml: Boolean(r.html_file),
      error: r.error,
      readAt: r.read_at,
      readBy: r.read_by,
      total: s ? s.total : null,
      // 画面のグラフ用（ユニットごと・月ごとの数だけ。利用者ごとの中身は送らない）
      units: s ? s.units.map((u) => Object.fromEntries(['id', 'name', 'color', 'residents', 'notes', 'important', 'incidents', 'hiyari', 'jiko', 'visits', 'photos', 'discharged'].map((k) => [k, u[k]]))) : null,
      months: s && s.months ? s.months : null,
      monthly: s && s.monthly ? s.monthly : null,
    };
  }
  // えらべる年・月：記録がある月と、もう報告がある月（新しい順）。先の月は入れない
  function available(all) {
    const months = new Set(all.filter((r) => r.kind === 'month').map((r) => r.period));
    const add = (n) => {
      if (!n.deletedAt && n.date && n.date.slice(0, 7) <= thisMonth()) months.add(n.date.slice(0, 7));
    };
    for (const u of units.values()) u.store.db.notes.forEach(add);
    archive.db.notes.forEach(add);
    const nendo = (m) => String(Number(m.slice(5)) >= 4 ? Number(m.slice(0, 4)) : Number(m.slice(0, 4)) - 1);
    const years = new Set([...all.filter((r) => r.kind === 'year').map((r) => r.period), ...[...months].map(nendo)]);
    return { months: [...months].sort().reverse(), years: [...years].sort().reverse() };
  }
  function list() {
    const all = sql.prepare('SELECT * FROM reports ORDER BY kind DESC, period DESC, version DESC').all().map((r) => view({ ...r }));
    return { reports: all, unread: all.filter((r) => !r.readAt && r.status !== 'error').length, startMonth, browser: Boolean(findBrowser()), now: thisMonth(), available: available(all) };
  }
  function markRead(id, me) {
    sql.prepare('UPDATE reports SET read_at = ?, read_by = ? WHERE id = ? AND read_at IS NULL').run(nowLocal(), me ? me.name : '', Number(id));
    return { ok: true };
  }
  function file(id) {
    const r = row(sql.prepare('SELECT * FROM reports WHERE id = ?').get(Number(id)));
    if (!r) throw fail(404, '報告が見つかりません', 'notFound');
    const rel = r.pdf_file || r.html_file;
    if (!rel) throw fail(404, 'ファイルがありません', 'notFound');
    const label = r.kind === 'month' ? `月次報告_${r.period}_v${r.version}` : `年度報告_${r.period}年度_v${r.version}`;
    return { path: path.join(dir, rel), name: `${label}${path.extname(rel)}` };
  }
  // 作り直す／前の月を作る（ケアマネジャー）。今の月は月の途中の数になる
  function rebuild(kind, period, me) {
    if (kind === 'year') {
      if (!YEAR_RE.test(String(period || ''))) throw fail(400, '年度が正しくありません', 'badPeriod');
      return make('year', String(period), 'manual', me);
    }
    if (!MONTH_RE.test(String(period || '')) || period > thisMonth()) throw fail(400, '月が正しくありません', 'badPeriod');
    return make('month', period, 'manual', me);
  }
  const hasMonth = (m) => Boolean(latest('month', m));

  return { autoRun, list, markRead, file, viewHtml, rebuild, hasMonth, monthSnapshot, yearSnapshot, close: () => sql.close() };
}

module.exports = { createReports, findBrowser };
