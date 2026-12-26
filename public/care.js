'use strict';
// ケアマネジャーのページ（ケアマネジャーのアカウントだけ）— 月次報告・退所者・ユニット移動
// ・画面の文字は日本語だけ（看護師のページと同じ）
// ・退所者の記録は見るだけ。消すのは「写真・動画」と「すべて削除（ゴミ箱へ30日）」だけ
// ・どちらも保存期間（⚙️ 設定、はじめは5年）がすぎるまでは押せない
// ・大事な操作（すべて削除・写真の削除）は、2回押す
(function () {
  const TABS = { reports: '月次報告', feedback: 'ご意見', archive: '退所者', move: 'ユニット移動', deleted: '削除記録', settings: '設定' };
  const REASONS = { healed: '治癒', stopped: '中止', period: '期間終了', discharged: '退所' };
  const ARM_MS = 3500;
  const WEEK = '日月火水木金土';

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const z = (n) => String(n).padStart(2, '0');

  const state = {
    tab: 'reports',
    reports: null,
    archive: null,
    residents: null,
    settings: null,
    yearsInput: null, // 設定の入力中の年数
    pairsDraft: null, // 設定の入力中の夜勤のペア { momo: 'ume', ume: 'momo' }
    deleted: null,
    unit: '', // 退所者・ユニット移動のしぼりこみ
    person: null, // { id, sub, detail, gallery, sel:Set }
    sheet: null,
    armed: null,
    makeKind: 'month',
    makePeriod: '',
  };

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), 2800);
  }
  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch('/api/care/' + path, {
        method: opts.method || 'GET',
        cache: 'no-store',
        headers: opts.body ? { 'Content-Type': 'application/json' } : {},
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new Error('サーバーにつながりません');
    }
    if (res.status === 401) {
      location.href = '/login.html';
      throw new Error('ログインしてください');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'エラーが起きました');
    return data;
  }

  // ---------- 日付の形 ----------
  const thisYear = () => String(new Date().getFullYear());
  function dayLabel(d) {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    const w = WEEK[new Date(y, m - 1, day).getDay()];
    return `${y}/${z(m)}/${z(day)}（${w}）`;
  }
  const isoDay = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d) ? String(iso).slice(0, 10) : `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  };
  const isoFull = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : `${dayLabel(isoDay(iso))} ${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  const jaMonth = (m) => `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月`;
  const size = (b) => (b >= 1024 * 1024 * 1024 ? `${(b / 1024 / 1024 / 1024).toFixed(2)} GB` : b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86400000));

  // 2回押し
  function armed(key) {
    if (state.armed && state.armed.key === key && state.armed.until > Date.now()) {
      state.armed = null;
      return true;
    }
    state.armed = { key, until: Date.now() + ARM_MS };
    render();
    setTimeout(() => {
      if (state.armed && state.armed.key === key && state.armed.until <= Date.now()) {
        state.armed = null;
        render();
      }
    }, ARM_MS + 50);
    return false;
  }
  const isArmed = (key) => state.armed && state.armed.key === key && state.armed.until > Date.now();

  // 保存期間中なら、削除できる日を書いた文
  const lockText = (p) => (p.retentionLocked ? `保存期間中のため削除できません（退所から${state.settings ? state.settings.retentionYears : ''}年・${p.deletableFrom ? esc(dayLabel(isoDay(p.deletableFrom))) + 'から削除できます' : ''}）` : '');

  const unitsList = () => (state.archive && state.archive.units) || (state.residents && state.residents.units) || [];
  const unitPill = (id, name, color) => `<span class="np-unit" style="--c:${esc(color || '#888')}">${esc(name || id)}</span>`;

  // ---------- 月次報告 ----------
  function monthOptions() {
    const now = state.reports ? state.reports.now : `${thisYear()}-${z(new Date().getMonth() + 1)}`;
    const out = [];
    let [y, m] = now.split('-').map(Number);
    for (let i = 0; i < 36; i++) {
      out.push(`${y}-${z(m)}`);
      m -= 1;
      if (!m) (m = 12), (y -= 1);
    }
    return out;
  }
  function yearOptions() {
    const d = new Date();
    const cur = d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1;
    return [cur, cur - 1, cur - 2, cur - 3].map(String);
  }
  const tot = (t) =>
    t ? `利用者 ${t.residents ?? '—'}名・記録 ${t.notes}件・重要 ${t.important}・${t.hiyari !== undefined ? `ヒヤリハット ${t.hiyari}・事故 ${t.jiko}` : `ヒヤリ・事故 ${t.incidents}`}・受診 ${t.visits}・写真 ${t.photos}・退所 ${t.discharged}` : '';
  function reportBox(r, main) {
    const label = r.kind === 'month' ? jaMonth(r.period) : `${r.period}年度（${r.period}年4月〜${Number(r.period) + 1}年3月）`;
    const st =
      r.status === 'ok' ? '<span class="cm-st ok">PDF</span>' : r.status === 'html_only' ? '<span class="cm-st warn">HTMLのみ</span>' : '<span class="cm-st ng">失敗</span>';
    return `<div class="cm-rep ${main ? '' : 'old'}">
      <div class="np-mhead">${main ? `<span class="cm-rlabel">${esc(label)}</span>` : ''}<span class="cm-ver">第${r.version}版</span>${st}${!r.readAt && r.status !== 'error' ? '<span class="np-new">未読</span>' : ''}
        <span class="np-when">${esc(r.createdAt)}（${r.trigger === 'auto' ? '自動' : esc(r.createdBy) + 'が作成'}）</span></div>
      ${r.total ? `<div class="cm-tot">${esc(tot(r.total))}</div>` : ''}
      ${r.error && r.status !== 'ok' ? `<div class="np-note">${r.status === 'html_only' ? 'PDFを作るブラウザ（Edge・Chrome）が見つからないため、HTMLで保存しました。開いてから印刷できます。' : esc(r.error)}</div>` : ''}
      ${r.status !== 'error' ? `<div class="np-actions"><a class="btn" href="/api/care/reports/${r.id}/view" target="_blank" rel="noopener" data-open="${r.id}">📄 開く（印刷）</a>${r.hasPdf ? `<a class="btn sub" href="/api/care/reports/${r.id}/file" target="_blank" rel="noopener" data-open="${r.id}">⬇ PDF</a>` : ''}</div>` : ''}
      ${r.readAt ? `<div class="np-by">既読：${esc(r.readAt)} ${esc(r.readBy)}</div>` : ''}
    </div>`;
  }
  function reportsView() {
    const s = state.reports;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const groups = new Map();
    for (const r of s.reports) {
      const k = `${r.kind}:${r.period}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const opts = state.makeKind === 'month' ? monthOptions() : yearOptions();
    if (!opts.includes(state.makePeriod)) state.makePeriod = state.makeKind === 'month' ? opts[1] : opts[0];
    const exists = groups.has(`${state.makeKind}:${state.makePeriod}`);
    let h = `<div class="np-filters cm-make">
      <p class="np-note">月次報告は毎月1日に、前の月の分を自動で作ります（${esc(jaMonth(s.startMonth))}の分から）。年度報告（4月〜3月）は4月1日に作ります。サーバーが止まっていた月は、起動したときに作ります。</p>
      ${s.browser ? '' : '<p class="np-err">PDFを作るブラウザ（Edge・Chrome）が見つかりません。報告はHTMLで保存されます。</p>'}
      <div class="cm-makerow">
        <select id="cm-kind" class="np-input"><option value="month" ${state.makeKind === 'month' ? 'selected' : ''}>月次報告</option><option value="year" ${state.makeKind === 'year' ? 'selected' : ''}>年度報告</option></select>
        <select id="cm-period" class="np-input">${opts.map((o) => `<option value="${o}" ${o === state.makePeriod ? 'selected' : ''}>${state.makeKind === 'month' ? jaMonth(o) + (o === s.now ? '（今月・途中）' : '') : o + '年度'}</option>`).join('')}</select>
        <button type="button" class="btn ${isArmed('make') ? 'armed' : ''}" id="cm-make">${isArmed('make') ? 'もう一度押す' : exists ? '🔁 作り直す' : '＋ 作る'}</button>
      </div>
      ${exists ? '<p class="np-note">作り直すと新しい版ができます。前の版も残ります。</p>' : ''}
    </div>`;
    if (!groups.size) return h + '<p class="np-empty">まだ報告はありません</p>';
    for (const [, list] of groups) {
      const [main, ...old] = list;
      h += `<article class="np-card">${reportBox(main, true)}${old.length ? `<details class="cm-old"><summary>前の版（${old.length}）</summary>${old.map((r) => reportBox(r, false)).join('')}</details>` : ''}</article>`;
    }
    return h;
  }

  // ---------- 退所者 ----------
  function unitFilter(list, counts) {
    const all = [{ id: '', name: '全ユニット', color: '' }, ...list];
    return `<div class="np-filter units" role="group" aria-label="ユニット">${all
      .map((u) => `<button type="button" data-unit="${esc(u.id)}" aria-pressed="${state.unit === u.id}" ${u.color ? `style="--c:${esc(u.color)}"` : ''}>${esc(u.name)}${counts ? `<span class="np-badge n">${counts[u.id || 'all'] || 0}</span>` : ''}</button>`)
      .join('')}</div>`;
  }
  function personCard(p) {
    const trash = p.cmDeletedAt
      ? `<div class="cm-trash"><b>🗑 ゴミ箱</b>${p.waitingReport ? `${esc(jaMonth(isoDay(p.dischargedAt).slice(0, 7)))}の月次報告ができるまで、完全には消しません。` : `あと${daysLeft(p.expiresAt)}日で完全に消えます（${esc(dayLabel(isoDay(p.expiresAt)))}）。`}
          <div class="np-actions"><button type="button" class="btn sub" data-restore="${esc(p.id)}">↩ ゴミ箱から戻す</button></div></div>`
      : '';
    return `<article class="np-card ${p.cmDeletedAt ? 'cm-intrash' : ''}">
      <div class="np-chead">${unitPill(p.fromUnit, p.fromUnitName, p.color)}<span class="np-name">${esc(p.name)} 様</span>${p.room ? `<span class="np-room">${esc(p.room)}</span>` : ''}<span class="np-count">${esc(size(p.bytes))}</span></div>
      <div class="cm-facts">退所：${esc(dayLabel(isoDay(p.dischargedAt)))}${p.dischargedBy ? `（${esc(p.dischargedBy)}）` : ''}<br>
        記録 ${p.notes}件・予定 ${p.events}件・看護のメモ ${p.nurseMemos}件・看護の作業 ${p.nurseTasks}件・写真 ${p.photos}枚・動画 ${p.videos}本</div>
      ${trash}
      ${p.cmDeletedAt ? '' : `<div class="cm-open"><button type="button" class="btn sub" data-person="${esc(p.id)}">📂 開く ›</button></div>`}
    </article>`;
  }
  function archiveView() {
    const s = state.archive;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    if (state.person) return personView();
    const counts = { all: s.people.length };
    for (const p of s.people) counts[p.fromUnit] = (counts[p.fromUnit] || 0) + 1;
    const list = s.people.filter((p) => !state.unit || p.fromUnit === state.unit);
    const total = list.reduce((t, p) => t + p.bytes, 0);
    return `<div class="np-filters">${unitFilter(s.units, counts)}<p class="np-note">退所した方の記録です（ユニットの記録・看護の記録・写真）。見るだけで、直せません。合計 ${esc(size(total))}</p></div>` + (list.map(personCard).join('') || '<p class="np-empty">退所者はいません</p>');
  }

  // 年 → 月 にまとめる（新しい月が上。いちばん新しい月だけ開く）
  function byMonth(items, dateOf, row) {
    const years = new Map();
    for (const x of items) {
      const d = dateOf(x) || '';
      const y = d.slice(0, 4) || '----';
      const m = d.slice(0, 7) || '----';
      if (!years.has(y)) years.set(y, new Map());
      const ms = years.get(y);
      if (!ms.has(m)) ms.set(m, []);
      ms.get(m).push(x);
    }
    let first = true;
    let h = '';
    for (const [y, ms] of [...years].sort((a, b) => b[0].localeCompare(a[0]))) {
      h += `<h3 class="cm-year">${esc(y)}年</h3>`;
      for (const [m, list] of [...ms].sort((a, b) => b[0].localeCompare(a[0]))) {
        h += `<details class="cm-month" ${first ? 'open' : ''}><summary>${esc(Number(m.slice(5, 7)))}月<span class="np-badge n">${list.length}</span></summary>${list.map(row).join('')}</details>`;
        first = false;
      }
    }
    return h;
  }
  const isVideo = (f) => /\.(mp4|mov|webm|m4v|3gp)$/i.test(f);
  const unitMedia = (f) => `/api/care/archive-media/${encodeURIComponent(f)}`;
  const nurseMedia = (f) => `/api/care/nurse-photo/${encodeURIComponent(f)}`;
  function thumb(f, url) {
    return isVideo(f)
      ? `<button type="button" class="np-ph cm-vid" data-view="${esc(url)}" data-video="1"><video src="${esc(url)}#t=0.1" preload="metadata" muted></video><span>▶ 動画</span></button>`
      : `<button type="button" class="np-ph" data-view="${esc(url)}"><img src="${esc(url)}" alt="" loading="lazy"></button>`;
  }
  function noteRow(n) {
    return `<div class="np-memo cm-note">
      <div class="np-mhead"><span class="np-when">${esc(dayLabel(n.date))}${n.time ? ' ' + esc(n.time) : ''}</span><span class="np-cat">${esc(n.category)}</span>${n.important ? '<span class="np-new">⭐ 重要</span>' : ''}</div>
      <div class="np-text">${esc(n.text)}</div>
      ${(n.media || []).length ? `<div class="np-photos">${n.media.map((m) => thumb(m.file, unitMedia(m.file))).join('')}</div>` : ''}
      ${n.mediaRemoved ? `<div class="np-note">（写真・動画 ${n.mediaRemoved}件は削除済み）</div>` : ''}
      <div class="np-by">記入：${esc(n.author || '')}</div>
    </div>`;
  }
  function eventRow(e) {
    const rep = e.repeat === 'weekly' ? '（毎週）' : e.repeat === 'monthly' ? '（毎月）' : '';
    return `<div class="np-memo cm-note"><div class="np-mhead"><span class="np-when">📅 ${esc(dayLabel(e.date))}${e.time ? ' ' + esc(e.time) : ''}${rep}</span></div><div class="np-text">${esc(e.title)}${e.memo ? '\n' + esc(e.memo) : ''}</div></div>`;
  }
  function memoRow(m) {
    return `<div class="np-memo cm-note"><div class="np-mhead"><span class="np-cat">${esc(m.type)}</span><span class="np-when">${esc(m.createdAt)}</span></div>
      <div class="np-text">${esc(m.text)}</div>
      ${(m.photos || []).length ? `<div class="np-photos">${m.photos.map((p) => thumb(p.file, nurseMedia(p.file))).join('')}</div>` : ''}
      <div class="np-by">記入：${esc(m.author)}${m.updatedAt ? `（${esc(m.updatedAt)} ${esc(m.updatedBy || '')}が修正）` : ''}</div></div>`;
  }
  function taskRow(t) {
    return `<div class="np-period cm-note"><div class="np-mhead"><span class="np-cat c-${esc(t.category)}">${esc(t.category)}</span><span class="np-range">${esc(t.startDate)} 〜 ${esc(t.endedAt ? t.endedAt.slice(0, 10) : '')}</span>${t.endReason ? `<span class="np-reason ${esc(t.endReason)}">${esc(REASONS[t.endReason] || t.endReason)}</span>` : ''}</div>
      <div class="np-text">${esc(t.text)}</div>
      ${t.photos.length ? `<div class="np-photos">${t.photos.map((p) => thumb(p.file, nurseMedia(p.file))).join('')}</div>` : ''}
      <div class="np-by">実施 ${t.doneCount}回・登録：${esc(t.createdBy)}${t.endedBy ? `・終了：${esc(t.endedBy)}` : ''}</div></div>`;
  }
  function personView() {
    const ps = state.person;
    const head = `<div class="np-filters cm-phead"><button type="button" class="btn sub" data-back="1">‹ 退所者の一覧へ</button></div>`;
    if (!ps.detail) return head + '<p class="np-empty">読み込み中…</p>';
    const p = ps.detail.person;
    const d = ps.detail;
    const subs = [['unit', `ユニットの記録（${p.notes}）`], ['nurse', `看護の記録（${p.nurseMemos + p.nurseTasks}）`], ['photo', `写真・動画（${p.photos + p.videos}）`]];
    let h = head + `<article class="np-card">
      <div class="np-chead">${unitPill(p.fromUnit, p.fromUnitName, p.color)}<span class="np-name">${esc(p.name)} 様</span>${p.room ? `<span class="np-room">${esc(p.room)}</span>` : ''}<span class="np-count">${esc(size(p.bytes))}</span></div>
      <div class="cm-facts">退所：${esc(isoFull(p.dischargedAt))}${p.dischargedBy ? `（${esc(p.dischargedBy)}）` : ''}${p.createdAt ? `<br>登録：${esc(dayLabel(isoDay(p.createdAt)))}` : ''}${p.deletableFrom ? `<br>保存期間：${esc(dayLabel(isoDay(p.deletableFrom)))}まで` : ''}</div>
      <div class="np-actions"><button type="button" class="btn" data-readmit="1">🏠 再入所</button>
        <button type="button" class="btn cm-danger ${isArmed('trash') ? 'armed' : ''}" data-trash="1" ${p.retentionLocked ? 'disabled' : ''}>${p.retentionLocked ? '🔒 すべて削除' : isArmed('trash') ? 'もう一度押すとゴミ箱へ' : '🗑 すべて削除'}</button></div>
      ${p.retentionLocked ? `<p class="np-note cm-lock">🔒 ${lockText(p)}</p>` : ''}
      <p class="np-note">「すべて削除」：ユニットの記録・看護の記録・写真をゴミ箱へ移します。保存期間がすぎてから押せます。ゴミ箱で30日たち、しかも退所した月の月次報告ができてから完全に消えます。それまでは戻せます。</p>
    </article>
    <div class="cm-subtabs" role="tablist">${subs.map(([k, l]) => `<button type="button" role="tab" data-sub="${k}" aria-pressed="${ps.sub === k}">${esc(l)}</button>`).join('')}</div>`;
    if (ps.sub === 'unit') {
      h += d.notes.length ? byMonth(d.notes, (n) => n.date, noteRow) : '<p class="np-empty">ユニットの記録はありません</p>';
      if (d.events.length) h += `<h3 class="cm-year">📅 予定（${d.events.length}）</h3>` + d.events.map(eventRow).join('');
    } else if (ps.sub === 'nurse') {
      h += '<h3 class="cm-year">📝 看護のメモ</h3>' + (d.nurse.memos.length ? byMonth(d.nurse.memos, (m) => m.createdAt, memoRow) : '<p class="np-note">ありません</p>');
      h += '<h3 class="cm-year">📜 看護の作業（履歴）</h3>' + (d.nurse.tasks.length ? byMonth(d.nurse.tasks, (t) => t.startDate, taskRow) : '<p class="np-note">ありません</p>');
    } else {
      const g = ps.gallery;
      if (!g) h += '<p class="np-empty">読み込み中…</p>';
      else if (!g.length) h += '<p class="np-empty">写真・動画はありません</p>';
      else {
        const selBytes = g.filter((x) => ps.sel.has(x.file)).reduce((t, x) => t + x.size, 0);
        h += `<div class="np-card cm-gtools">
          <div class="np-actions">
            <button type="button" class="btn cm-danger ${isArmed('delsel') ? 'armed' : ''}" data-delsel="1" ${ps.sel.size && !p.retentionLocked ? '' : 'disabled'}>${isArmed('delsel') ? 'もう一度押すと削除' : `選んだものを削除（${ps.sel.size}）`}</button>
            <button type="button" class="btn cm-danger ${isArmed('delall') ? 'armed' : ''}" data-delall="1" ${p.retentionLocked ? 'disabled' : ''}>${isArmed('delall') ? 'もう一度押すと全部削除' : `すべて削除（${g.length}）`}</button>
          </div>
          ${p.retentionLocked ? `<p class="np-note cm-lock">🔒 ${lockText(p)}</p>` : ''}
          <p class="np-note">写真・動画はすぐに消えます（元に戻せません）。記録の文は残ります。${ps.sel.size ? `選んだ分：${esc(size(selBytes))}` : '消したいものを押して選んでください。'}</p></div>
          <div class="cm-gallery">${g
            .map((x) => {
              const url = x.src === 'nurse' ? nurseMedia(x.file) : unitMedia(x.file);
              const on = ps.sel.has(x.file);
              return `<div class="cm-gitem ${on ? 'on' : ''}">
                <button type="button" class="cm-gsel" data-sel="${esc(x.file)}" aria-pressed="${on}" title="選ぶ">${on ? '✓' : ''}</button>
                ${x.video ? `<button type="button" class="cm-gimg" data-view="${esc(url)}" data-video="1"><video src="${esc(url)}#t=0.1" preload="metadata" muted></video><span class="cm-play">▶</span></button>` : `<button type="button" class="cm-gimg" data-view="${esc(url)}"><img src="${esc(url)}" alt="" loading="lazy"></button>`}
                <div class="cm-gcap">${x.src === 'nurse' ? '<b class="cm-nurse">看護</b>' : ''}${esc(x.date ? dayLabel(x.date) : '')}<br><small>${esc(x.category)}・${esc(size(x.size))}</small></div>
              </div>`;
            })
            .join('')}</div>`;
      }
    }
    return h;
  }

  // ---------- 設定（保存期間） ----------
  function settingsView() {
    const s = state.settings;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const v = state.yearsInput == null ? s.retentionYears : state.yearsInput;
    const opts = [];
    for (let y = s.min; y <= 10; y++) opts.push(y);
    if (!opts.includes(Number(v))) opts.push(Number(v));
    const log = s.log.length
      ? `<ul class="cm-log">${s.log.map((x) => `<li>${esc(isoFull(x.at))}　${esc(x.from)}年 → ${esc(x.to)}年${x.by ? `（${esc(x.by)}）` : ''}</li>`).join('')}</ul>`
      : '<p class="np-note">まだ変えていません（はじめの設定のままです）。</p>';
    return `<article class="np-card cm-set">
      <h2 class="cm-year">🔒 退所者の記録の保存期間</h2>
      <p class="np-note">退所した日から、この年数がすぎるまでは「すべて削除」と写真・動画の削除ができません。はじめは${s.default}年です。${s.min}年（国の基準）より短くはできません。</p>
      <div class="cm-makerow">
        <select id="cm-years" class="np-input">${opts.map((y) => `<option value="${y}" ${y === Number(v) ? 'selected' : ''}>${y}年</option>`).join('')}</select>
        <button type="button" class="btn ${isArmed('years') ? 'armed' : ''}" id="cm-years-save" ${Number(v) === s.retentionYears ? 'disabled' : ''}>${isArmed('years') ? 'もう一度押す' : '保存する'}</button>
      </div>
      <p class="np-note">市町村の条例で決まっている年数を、施設の担当者に確かめてから変えてください。変えた記録（いつ・だれが）は下に残ります。</p>
      <h3 class="cm-year">変えた記録</h3>${log}
    </article>` + pairsView();
  }

  // 夜勤のペア：ユニットのアカウントが見られるのは、自分のユニットとペアのユニットだけ
  function pairMap() {
    if (state.pairsDraft) return state.pairsDraft;
    const m = {};
    for (const [a, b] of state.settings.pairs || []) {
      m[a] = b;
      m[b] = a;
    }
    return m;
  }
  function pairsView() {
    const s = state.settings;
    const m = pairMap();
    const units = s.units || [];
    const nameOf = (id) => (units.find((u) => u.id === id) || {}).name || id;
    const rows = units
      .map((u) => `<div class="cm-prow" style="--c:${esc(u.color)}">${unitPill(u.id, u.name, u.color)}<span class="cm-parrow">↔</span>
        <select class="np-input" data-pair="${esc(u.id)}"><option value="">ペアなし（自分のユニットだけ）</option>${units.filter((x) => x.id !== u.id).map((x) => `<option value="${esc(x.id)}" ${m[u.id] === x.id ? 'selected' : ''}>${esc(x.name)}${m[x.id] && m[x.id] !== u.id ? `（いま ${esc(nameOf(m[x.id]))} とペア）` : ''}</option>`).join('')}</select></div>`)
      .join('');
    const log = (s.pairLog || []).length
      ? `<ul class="cm-log">${s.pairLog.map((x) => `<li>${esc(isoFull(x.at))}${x.by ? `（${esc(x.by)}）` : ''}</li>`).join('')}</ul>`
      : '<p class="np-note">まだ変えていません。</p>';
    return `<article class="np-card cm-set cm-pairs">
      <h2 class="cm-year">🌙 夜勤のペア（見られるユニット）</h2>
      <p class="np-note">ユニットのアカウントが見られるのは、自分のユニットと、ここで決めたペアのユニットだけです。ペアのユニットでは、見る・書く・自分が書いた記録を直すことができ、消すことはできません。看護師とケアマネジャーは、全部のユニットを見られます。</p>
      ${rows}
      <div class="np-actions"><button type="button" class="btn ${isArmed('pairs') ? 'armed' : ''}" id="cm-pairs-save" ${state.pairsDraft ? '' : 'disabled'}>${isArmed('pairs') ? 'もう一度押す' : 'ペアを保存する'}</button>
        ${state.pairsDraft ? '<button type="button" class="btn sub" id="cm-pairs-reset">やめる</button>' : ''}</div>
      <h3 class="cm-year">変えた記録</h3>${log}
    </article>`;
  }

  // ---------- 削除記録（ユニットで消された記録。ケアマネジャーは見るだけ） ----------
  function deletedView() {
    const s = state.deleted;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const list = s.items.filter((x) => !state.unit || x.unit === state.unit);
    const counts = { all: s.items.length };
    for (const x of s.items) counts[x.unit] = (counts[x.unit] || 0) + 1;
    const card = (x) => {
      const st = x.hiddenAt
        ? `<span class="cm-st warn">ユニットの画面からは消えた（${esc(dayLabel(isoDay(x.hiddenAt)))}）</span>`
        : '<span class="cm-st ok">ユニットのゴミ箱の中（ユニットで戻せる）</span>';
      const hist = (x.history || []).length
        ? `<details class="cm-month"><summary>✏️ 修正の記録（${x.history.length}回）</summary>${[...x.history].reverse().map((h) => `<div class="np-memo cm-note"><div class="np-mhead"><span class="np-when">${esc(isoFull(h.at))}</span><span class="np-cat">${esc(h.byName || '')} が修正</span></div><div class="np-text">直す前：${esc((h.before && h.before.text) || '')}</div></div>`).join('')}</details>`
        : '';
      return `<article class="np-card">
        <div class="np-chead">${unitPill(x.unit, x.unitName, x.color)}<span class="np-when">${x.kind === 'event' ? '📅 予定 ' : ''}${esc(dayLabel(x.date))}${x.time ? ' ' + esc(x.time) : ''}</span>${x.patient ? `<span class="np-name">${esc(x.patient)} 様</span>` : ''}<span class="np-cat">${esc(x.category || '')}</span></div>
        <div class="np-text">${esc(x.text)}</div>
        ${x.media ? `<div class="np-note">写真・動画 ${x.media}件</div>` : ''}
        <div class="np-by">記入：${esc(x.author || '—')}　｜　削除：${esc(isoFull(x.deletedAt))}${x.deletedBy ? `（${esc(x.deletedBy)}）` : ''}</div>
        <div class="np-mhead">${st}</div>${hist}
      </article>`;
    };
    return `<div class="np-filters">${unitFilter(s.units, counts)}<p class="np-note">ユニットで消された記録と予定です。記録は消えずに残っています（紙の記録の二重線と同じ）。ここでは見るだけで、直したり消したりはできません。${s.total > s.items.length ? `新しい${s.items.length}件を表示しています（全部で${s.total}件）。` : ''}</p></div>` + (list.map(card).join('') || '<p class="np-empty">消された記録はありません</p>');
  }

  // ---------- ユニット移動 ----------
  function moveView() {
    const s = state.residents;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const list = s.units.filter((u) => !state.unit || u.id === state.unit);
    return (
      `<div class="np-filters">${unitFilter(s.units)}<p class="np-note">入所中の方を、記録・予定・写真ごと別のユニットへ移します。移す前に自動でバックアップを取ります。看護の記録もいっしょに移ります。</p></div>` +
      list
        .map(
          (u) => `<article class="np-card"><div class="np-chead">${unitPill(u.id, u.name, u.color)}<span class="np-count">空き ${u.free.length}枠</span></div>
        ${u.people.length ? u.people.map((p) => `<div class="cm-mrow"><span><b>No.${p.slot}</b>　${esc(p.name)} 様${p.room ? `<small class="np-room">　${esc(p.room)}</small>` : ''}</span><button type="button" class="btn sub" data-move="${esc(u.id)}|${esc(p.id)}">🔀 移動</button></div>`).join('') : '<p class="np-note">入所中の方はいません</p>'}
      </article>`
        )
        .join('')
    );
  }

  // ---------- 下から出る画面（再入所・移動） ----------
  function openSheet(sheet) {
    state.sheet = Object.assign({ error: '' }, sheet);
    $('#cm-back').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet();
  }
  function closeSheet() {
    state.sheet = null;
    $('#cm-back').hidden = true;
    document.body.style.overflow = '';
  }
  function renderSheet() {
    const sh = state.sheet;
    if (!sh) return;
    const units = sh.units.filter((u) => u.id !== sh.exclude);
    const u = units.find((x) => x.id === sh.unit);
    if (u && !u.free.includes(sh.slot)) sh.slot = u.free[0] || 0;
    $('#cm-sheet').innerHTML = `<div class="np-grab"></div><button type="button" class="kt-inline" data-tour-help="" aria-label="使い方ガイド">❓</button><h2>${esc(sh.title)}</h2><p class="np-note" style="text-align:center">${esc(sh.name)} 様</p>
      <div class="np-step"><b>① ユニット</b><div class="np-grid">${units
        .map((x) => `<button type="button" class="np-pick" style="--c:${esc(x.color)}" data-sunit="${esc(x.id)}" aria-pressed="${x.id === sh.unit}" ${x.free.length ? '' : 'disabled'}>${esc(x.name)}<small>空き ${x.free.length}</small></button>`)
        .join('')}</div></div>
      ${u ? `<div class="np-step"><b>② 枠（空いている枠）</b><div class="np-chips">${u.free.map((n) => `<button type="button" class="np-pick" data-sslot="${n}" aria-pressed="${n === sh.slot}">No.${n}</button>`).join('')}</div></div>` : ''}
      ${sh.note ? `<p class="np-note">${esc(sh.note)}</p>` : ''}
      ${sh.error ? `<p class="np-err">${esc(sh.error)}</p>` : ''}
      <div class="np-actions"><button type="button" class="btn sub" data-cancel="1">やめる</button><button type="button" class="btn" data-ssave="1" ${u && sh.slot ? '' : 'disabled'}>${esc(sh.ok)}</button></div>`;
  }
  async function saveSheet() {
    const sh = state.sheet;
    try {
      if (sh.kind === 'readmit') {
        await api(`archive/${sh.id}/readmit`, { method: 'POST', body: { unit: sh.unit, slot: sh.slot } });
        toast('再入所しました（記録はユニットに戻りました）');
        state.person = null;
      } else {
        await api('move', { method: 'POST', body: { from: sh.from, patientId: sh.id, to: sh.unit, slot: sh.slot } });
        toast('ユニットを移動しました');
      }
      closeSheet();
      await load();
    } catch (err) {
      sh.error = err.message;
      renderSheet();
    }
  }

  // ---------- 画面を書く・読む ----------
  function render() {
    $('#cm-title').textContent = TABS[state.tab];
    document.title = `${TABS[state.tab]}｜ケアマネジャー`;
    document.querySelectorAll('.np-tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    const unread = state.reports ? state.reports.unread : 0;
    $('#cm-rbadge').hidden = !unread;
    $('#cm-rbadge').textContent = unread;
    // 💬 ご意見：ご意見ボックスの画面（/feedback.html?embed=1）を中に出す。描き直しで読みこみ直さないよう、別の場所に1回だけ作る
    const fbTab = state.tab === 'feedback';
    $('#cm-main').hidden = fbTab;
    $('#cm-fb').hidden = !fbTab;
    if (fbTab && !$('#cm-fb iframe')) $('#cm-fb').innerHTML = '<iframe src="/feedback.html?embed=1" title="ご意見ボックス"></iframe>';
    $('#cm-fbadge').hidden = !state.fbNew;
    $('#cm-fbadge').textContent = state.fbNew || '';
    if (fbTab) return;
    $('#cm-main').innerHTML = state.tab === 'reports' ? reportsView() : state.tab === 'archive' ? archiveView() : state.tab === 'settings' ? settingsView() : state.tab === 'deleted' ? deletedView() : moveView();
  }
  async function load() {
    try {
      const [reports, archive, residents, settings, deleted] = await Promise.all([api('reports'), api('archive'), api('residents'), api('settings'), api('deleted')]);
      Object.assign(state, { reports, archive, residents, settings, deleted });
      // ご意見ボックスで、まだ「受付」のままの数（タブの赤い数字）
      try {
        state.fbNew = (await (await fetch('/api/feedback', { cache: 'no-store' })).json()).newCount || 0;
      } catch {}
      if (state.person && !archive.people.some((p) => p.id === state.person.id && !p.cmDeletedAt)) state.person = null;
    } catch (err) {
      toast(err.message);
    }
    render();
  }
  async function openPerson(id, sub = 'unit') {
    state.person = { id, sub, detail: null, gallery: null, sel: new Set() };
    window.scrollTo({ top: 0 });
    render();
    try {
      state.person.detail = await api(`archive/${id}`);
      if (sub === 'photo') state.person.gallery = await api(`archive/${id}/gallery`);
    } catch (err) {
      toast(err.message);
    }
    render();
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button, a');
    if (!el) {
      if (e.target.closest('#cm-viewer')) closeViewer();
      if (e.target.id === 'cm-back') closeSheet();
      return;
    }
    const d = el.dataset;
    if (el.classList.contains('np-vclose')) return closeViewer();
    if (d.view) return openViewer(d.view, d.video === '1');
    if (d.tab) {
      state.tab = d.tab;
      state.unit = '';
      try {
        localStorage.setItem('kaigo-care-tab', d.tab);
      } catch {}
      window.scrollTo({ top: 0 });
      return render();
    }
    if (d.open) {
      // 開いたら既読にする（リンクはそのまま新しいタブで開く）
      api(`reports/${d.open}/read`, { method: 'POST', body: {} }).then(load).catch(() => {});
      return;
    }
    if (el.id === 'cm-make') {
      if (!armed('make')) return;
      el.disabled = true;
      toast('報告を作っています…（1分ほどかかることがあります）');
      try {
        await api('reports', { method: 'POST', body: { kind: state.makeKind, period: state.makePeriod } });
        toast('報告を作りました');
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if (el.id === 'cm-pairs-reset') {
      state.pairsDraft = null;
      return render();
    }
    if (el.id === 'cm-pairs-save') {
      if (!armed('pairs')) return;
      const m = pairMap();
      const seen = new Set();
      const pairs = [];
      for (const [a, b] of Object.entries(m)) {
        if (!b || seen.has(a)) continue;
        seen.add(a);
        seen.add(b);
        pairs.push([a, b]);
      }
      try {
        state.settings = await api('settings/pairs', { method: 'PUT', body: { pairs } });
        state.pairsDraft = null;
        toast('夜勤のペアを保存しました');
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if (el.id === 'cm-years-save') {
      if (!armed('years')) return;
      try {
        state.settings = await api('settings', { method: 'PUT', body: { retentionYears: Number(state.yearsInput) } });
        state.yearsInput = null;
        toast(`保存期間を${state.settings.retentionYears}年にしました`);
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if ('unit' in d && el.closest('.np-filter')) {
      state.unit = d.unit;
      return render();
    }
    if (d.person) return openPerson(d.person);
    if (d.back) {
      state.person = null;
      return render();
    }
    if (d.sub) {
      state.person.sub = d.sub;
      render();
      if (d.sub === 'photo' && !state.person.gallery) {
        state.person.gallery = await api(`archive/${state.person.id}/gallery`).catch((err) => (toast(err.message), []));
        render();
      }
      return;
    }
    if (d.sel) {
      const s = state.person.sel;
      s.has(d.sel) ? s.delete(d.sel) : s.add(d.sel);
      return render();
    }
    if (d.delsel || d.delall) {
      if (!armed(d.delall ? 'delall' : 'delsel')) return;
      const ps = state.person;
      try {
        const r = await api(`archive/${ps.id}/photos-delete`, { method: 'POST', body: d.delall ? { all: true } : { files: [...ps.sel] } });
        toast(`${r.removed}件を削除しました`);
      } catch (err) {
        toast(err.message);
      }
      await load();
      return openPerson(ps.id, 'photo');
    }
    if (d.trash) {
      if (!armed('trash')) return;
      try {
        await api(`archive/${state.person.id}/trash`, { method: 'POST', body: {} });
        toast('ゴミ箱に移しました（30日以内なら戻せます）');
        state.person = null;
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if (d.restore) {
      try {
        await api(`archive/${d.restore}/restore`, { method: 'POST', body: {} });
        toast('ゴミ箱から戻しました');
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if (d.readmit) {
      const p = state.person.detail.person;
      const units = state.residents.units;
      const home = units.find((u) => u.id === p.fromUnit && u.free.length) || units.find((u) => u.free.length);
      return openSheet({ kind: 'readmit', id: p.id, name: p.name, title: '🏠 再入所', ok: '再入所する', units, unit: home ? home.id : '', slot: home ? (home.free.includes(p.fromSlot) ? p.fromSlot : home.free[0]) : 0, note: '記録・予定・写真・看護の記録は、えらんだユニットに戻ります。ユニットからまた見えるようになります。' });
    }
    if (d.move) {
      const [from, id] = d.move.split('|');
      const u = state.residents.units.find((x) => x.id === from);
      const p = u.people.find((x) => x.id === id);
      const units = state.residents.units;
      const first = units.find((x) => x.id !== from && x.free.length);
      return openSheet({ kind: 'move', id, from, exclude: from, name: p.name, title: `🔀 ユニット移動（${u.name}から）`, ok: '移動する', units, unit: first ? first.id : '', slot: first ? first.free[0] : 0, note: '移す前に、両方のユニットのバックアップを自動で取ります。' });
    }
    if (d.sunit) {
      state.sheet.unit = d.sunit;
      state.sheet.slot = 0;
      const u = state.sheet.units.find((x) => x.id === d.sunit);
      state.sheet.slot = u.free[0] || 0;
      return renderSheet();
    }
    if (d.sslot) {
      state.sheet.slot = Number(d.sslot);
      return renderSheet();
    }
    if (d.cancel) return closeSheet();
    if (d.ssave) return saveSheet();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'cm-kind') {
      state.makeKind = e.target.value;
      state.makePeriod = '';
      render();
    }
    if (e.target.dataset && e.target.dataset.pair !== undefined) {
      // 片方を変えたら、相手のユニットも合わせる（前のペアは外れる）
      const m = { ...pairMap() };
      const a = e.target.dataset.pair;
      const b = e.target.value;
      if (m[a]) delete m[m[a]];
      delete m[a];
      if (b) {
        if (m[b]) delete m[m[b]];
        m[a] = b;
        m[b] = a;
      }
      state.pairsDraft = m;
      return render();
    }
    if (e.target.id === 'cm-years') {
      state.yearsInput = Number(e.target.value);
      render();
    }
    if (e.target.id === 'cm-period') {
      state.makePeriod = e.target.value;
      render();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#cm-viewer').hidden) closeViewer();
    else if (state.sheet) closeSheet();
  });

  function openViewer(url, video) {
    $('#cm-viewer .cm-vbox').innerHTML = video ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : `<img src="${esc(url)}" alt="">`;
    $('#cm-viewer').hidden = false;
  }
  function closeViewer() {
    $('#cm-viewer .cm-vbox').innerHTML = '';
    $('#cm-viewer').hidden = true;
  }

  try {
    const t = localStorage.getItem('kaigo-care-tab');
    if (TABS[t]) state.tab = t;
  } catch {}
  if (TABS[location.hash.slice(1)]) state.tab = location.hash.slice(1);
  render();
  load();
  setInterval(() => {
    if (!state.sheet && !state.person && state.yearsInput == null && !state.pairsDraft && state.tab !== 'feedback') load();
  }, 30000);
})();
