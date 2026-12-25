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
    const out = { kind: 'month', month, generatedAt: nowLocal(), total: { residents: 0, discharged: 0, notes: 0, important: 0, incidents: 0, visits: 0, events: 0, photos: 0 }, units: [] };
    const gone = archive.db.patients;
    for (const u of units.values()) {
      const isInc = u.store.isIncident;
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
    const keys = ['residents', 'discharged', 'notes', 'important', 'incidents', 'visits', 'events', 'photos'];
    out.monthly = snaps.map((s) => (s ? s.total : null));
    out.total = Object.fromEntries(keys.map((k) => [k, k === 'residents' ? null : snaps.reduce((t, s) => t + (s ? s.total[k] || 0 : 0), 0)]));
    for (const u of units.values()) {
      const perMonth = snaps.map((s) => (s ? s.units.find((x) => x.id === u.id) || null : null));
      const people = new Map();
      perMonth.forEach((um, i) => {
        if (!um) return;
        for (const r of um.perResident) {
          const e = people.get(r.id) || { id: r.id, name: r.name, room: r.room, months: Array(12).fill(null), important: 0, incidents: 0, visits: 0, notes: 0, discharged: '' };
          e.name = r.name;
          e.months[i] = r.notes;
          e.notes += r.notes;
          e.important += r.important;
          e.incidents += r.incidents;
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
        visits: sum('visits'),
        photos: sum('photos'),
        discharged: sum('discharged'),
        people: [...people.values()],
      });
    }
    return out;
  }

  // ---------- 印刷用の HTML（A4 横） ----------
  const CSS = `@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:"Yu Gothic","Meiryo","Hiragino Sans","Noto Sans CJK JP","Noto Sans JP",sans-serif;color:#111;margin:0;font-size:11pt}
  .page{page-break-after:always}.page:last-child{page-break-after:auto}h1{font-size:18pt;margin:0 0 4px}h2{font-size:15pt;margin:0 0 6px;padding-left:8px;border-left:8px solid var(--c,#1565c0)}
  .meta{color:#555;font-size:9.5pt;margin-bottom:10px}table{border-collapse:collapse;width:100%;margin:6px 0 10px;table-layout:fixed}tr>:first-child{width:22%}th,td{border:1px solid #999;padding:4px 6px;text-align:right}th{background:#eef2f7;font-weight:700}
  td.l,th.l{text-align:left}tr.sum td{font-weight:800;background:#f6f6f6}.tiles{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.tile{border:1px solid #bbb;border-radius:6px;padding:6px 10px;min-width:120px}
  .tile b{display:block;font-size:18pt}.tile small{color:#555}.up{color:#b71c1c}.down{color:#1b5e20}.note{color:#555;font-size:9pt}.gone{color:#8a4b00}.cats{font-size:9.5pt;color:#333}`;
  const diff = (a, b) => (b == null ? '' : a - b > 0 ? `<small class="up">（前月比 +${a - b}）</small>` : a - b < 0 ? `<small class="down">（前月比 ${a - b}）</small>` : '<small>（前月と同じ）</small>');
  const cell = (v) => (v == null ? '<td>—</td>' : `<td>${v}</td>`);

  function monthHtml(s) {
    const t = s.total;
    const p = s.prev || {};
    const tile = (label, k) => `<div class="tile"><small>${label}</small><b>${t[k]}</b>${s.prev ? diff(t[k], p[k]) : ''}</div>`;
    let h = `<section class="page"><h1>月次報告　${jaMonth(s.month)}</h1><div class="meta">施設全体のまとめ　｜　作成：${esc(s.generatedAt)}　｜　くわしい内容は、アプリの各利用者の記録で確認してください</div>
    <div class="tiles">${tile('利用者（月内）', 'residents')}${tile('記録', 'notes')}${tile('重要', 'important')}${tile('ヒヤリ・事故', 'incidents')}${tile('受診（予定）', 'visits')}${tile('写真・動画', 'photos')}${tile('退所', 'discharged')}</div>
    <table><tr><th class="l">ユニット</th><th>利用者</th><th>記録</th><th>重要</th><th>ヒヤリ・事故</th><th>受診</th><th>予定</th><th>写真・動画</th><th>退所</th></tr>`;
    for (const u of s.units) h += `<tr><td class="l">${esc(u.name)}</td><td>${u.residents}</td><td>${u.notes}</td><td>${u.important}</td><td>${u.incidents}</td><td>${u.visits}</td><td>${u.events}</td><td>${u.photos}</td><td>${u.discharged}</td></tr>`;
    h += `<tr class="sum"><td class="l">合計</td><td>${t.residents}</td><td>${t.notes}</td><td>${t.important}</td><td>${t.incidents}</td><td>${t.visits}</td><td>${t.events}</td><td>${t.photos}</td><td>${t.discharged}</td></tr></table>
    <p class="note">※ 受診はカレンダーの予定（受診・病院・通院・歯科など）の数です。看護師のページの記録は報告にふくみません。</p></section>`;
    for (const u of s.units) {
      const cats = Object.entries(u.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)} ${v}`).join('　');
      h += `<section class="page" style="--c:${esc(u.color)}"><h2>${esc(u.name)}　${jaMonth(s.month)}</h2><div class="meta">利用者 ${u.residents}名　記録 ${u.notes}件（全体・共有 ${u.shared}件をふくむ）</div>
      <table><tr><th class="l">利用者</th><th class="l">居室</th><th>記録</th><th>重要</th><th>ヒヤリ・事故</th><th>受診</th><th>写真・動画</th></tr>`;
      for (const r of u.perResident) h += `<tr><td class="l">${esc(r.name)} 様${r.discharged ? `<span class="gone">（退所 ${esc(r.dischargedOn.slice(5).replace('-', '/'))}）</span>` : ''}</td><td class="l">${esc(r.room)}</td><td>${r.notes}</td><td>${r.important}</td><td>${r.incidents}</td><td>${r.visits}</td><td>${r.photos}</td></tr>`;
      if (!u.perResident.length) h += '<tr><td class="l" colspan="7">この月の利用者はいません</td></tr>';
      h += `<tr class="sum"><td class="l" colspan="2">ユニット合計</td><td>${u.notes}</td><td>${u.important}</td><td>${u.incidents}</td><td>${u.visits}</td><td>${u.photos}</td></tr></table>
      <div class="cats"><b>記録の種類：</b>${cats || 'なし'}</div></section>`;
    }
    return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>月次報告 ${jaMonth(s.month)}</title><style>${CSS}</style></head><body>${h}</body></html>`;
  }

  function yearHtml(s) {
    const head = s.months.map((m) => `<th>${Number(m.slice(5))}月</th>`).join('');
    const missing = s.months.filter((m, i) => !s.have[i]).map(jaMonth);
    const row = (label, k) => `<tr><td class="l">${label}</td>${s.monthly.map((t) => cell(t ? t[k] : null)).join('')}<td><b>${k === 'residents' ? '' : s.total[k]}</b></td></tr>`;
    let h = `<section class="page"><h1>年度報告　${s.year}年度（${s.year}年4月〜${s.year + 1}年3月）</h1><div class="meta">施設全体のまとめ　｜　作成：${esc(s.generatedAt)}　｜　月次報告の数から作成</div>
    ${missing.length ? `<p class="note">※ 月次報告がない月：${missing.join('、')}（「—」で表示）</p>` : ''}
    <table><tr><th class="l">項目</th>${head}<th>年度計</th></tr>${row('利用者', 'residents')}${row('記録', 'notes')}${row('重要', 'important')}${row('ヒヤリ・事故', 'incidents')}${row('受診', 'visits')}${row('写真・動画', 'photos')}${row('退所', 'discharged')}</table>
    <table><tr><th class="l">ユニット</th><th>記録</th><th>重要</th><th>ヒヤリ・事故</th><th>受診</th><th>写真・動画</th><th>退所</th></tr>`;
    for (const u of s.units) h += `<tr><td class="l">${esc(u.name)}</td><td>${u.notes}</td><td>${u.important}</td><td>${u.incidents}</td><td>${u.visits}</td><td>${u.photos}</td><td>${u.discharged}</td></tr>`;
    h += `<tr class="sum"><td class="l">合計</td><td>${s.total.notes}</td><td>${s.total.important}</td><td>${s.total.incidents}</td><td>${s.total.visits}</td><td>${s.total.photos}</td><td>${s.total.discharged}</td></tr></table></section>`;
    for (const u of s.units) {
      h += `<section class="page" style="--c:${esc(u.color)}"><h2>${esc(u.name)}　${s.year}年度</h2><div class="meta">利用者ごとの記録の数（月ごと）と、年度の合計</div>
      <table><tr><th class="l">利用者</th>${head}<th>記録計</th><th>重要</th><th>ヒヤリ・事故</th><th>受診</th></tr>`;
      for (const r of u.people) h += `<tr><td class="l">${esc(r.name)} 様${r.discharged ? '<span class="gone">（退所）</span>' : ''}</td>${r.months.map(cell).join('')}<td><b>${r.notes}</b></td><td>${r.important}</td><td>${r.incidents}</td><td>${r.visits}</td></tr>`;
      if (!u.people.length) h += `<tr><td class="l" colspan="17">記録がありません</td></tr>`;
      h += `<tr class="sum"><td class="l">ユニット計</td>${u.monthNotes.map(cell).join('')}<td>${u.notes}</td><td>${u.important}</td><td>${u.incidents}</td><td>${u.visits}</td></tr></table></section>`;
    }
    return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>年度報告 ${s.year}年度</title><style>${CSS}</style></head><body>${h}</body></html>`;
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
    };
  }
  function list() {
    const all = sql.prepare('SELECT * FROM reports ORDER BY kind DESC, period DESC, version DESC').all().map((r) => view({ ...r }));
    return { reports: all, unread: all.filter((r) => !r.readAt && r.status !== 'error').length, startMonth, browser: Boolean(findBrowser()), now: thisMonth() };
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

  return { autoRun, list, markRead, file, rebuild, hasMonth, monthSnapshot, yearSnapshot, close: () => sql.close() };
}

module.exports = { createReports, findBrowser };
