'use strict';
// ケアマネジャーのページ（ケアマネジャーのアカウントだけ）— 月次報告・退所者・ユニット移動
// ・画面の文字は日本語だけ（看護師のページと同じ）
// ・退所者の記録は見るだけ。消すのは「写真・動画」と「すべて削除（ゴミ箱へ30日）」だけ
// ・どちらも保存期間（⚙️ 設定、はじめは5年）がすぎるまでは押せない
// ・大事な操作（すべて削除・写真の削除）は、2回押す
(function () {
  const TABS = { reports: '月次報告', feedback: 'ご意見', archive: '退所者', move: 'ユニット移動', deleted: '削除記録', accounts: 'アカウント', settings: '設定' };
  const REASONS = { healed: '治った', stopped: '中止', period: '期間が終わった', discharged: '退所' };
  const ARM_MS = 3500;
  const WEEK = '日月火水木金土';
  const { fruit, unitBar } = window.StaffUI;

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
    metric: 'notes', // 報告のグラフに出す数
    chart: 'unit', // 年度報告のグラフ（unit：ユニットごと、month：月ごと）
    q: '', // 退所者をさがす言葉
    mv: { from: '', id: '', to: '', slot: 0 }, // 移動の画面でえらんだもの
    undoMove: null,
    pairPick: '', // 夜勤のペアを変えるとき、1つ目に押したユニット
    accounts: null, // 全アカウント（名前・パスワードの管理）
    tempPw: null, // { id, pw } リセットしたときの仮のパスワード（この画面にだけ出す）
  };

  function toast(msg, undo) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" data-undomove="1">元にもどす</button>' : ''}`;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), undo ? 9000 : 3200);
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

  const unitTag = (id, name, color, size = 28) => `${fruit(id, color, size)}<span class="np-room">${esc(name || id)}</span>`;

  // ---------- 月次報告 ----------
  // えらべるのは、データか報告がある年・月だけ（新しい順）
  const curNendo = () => {
    const [y, m] = state.reports.now.split('-').map(Number);
    return String(m >= 4 ? y : y - 1);
  };
  const periods = (kind) => state.reports.available[kind === 'month' ? 'months' : 'years'];
  // はじめに出すもの：年度報告は今の年度、月次報告は先月（今月はまだ途中のため）
  function firstPeriod(kind, year) {
    const list = periods(kind).filter((p) => !year || p.startsWith(year));
    if (kind === 'year') return list.includes(curNendo()) ? curNendo() : list[0] || '';
    return list.find((p) => p < state.reports.now) || list[0] || '';
  }
  const versionsOf = (kind, period) => state.reports.reports.filter((r) => r.kind === kind && r.period === period);
  const METRICS = [['notes', '記録', '件'], ['important', '重要', '件'], ['hiyari', 'ヒヤリハット', '件'], ['jiko', '事故', '件'], ['incidents', 'ヒヤリ・事故', '件'], ['visits', '受診', '件'], ['photos', '写真', '枚'], ['discharged', '退所', '名']];
  const num = (n) => Number(n || 0).toLocaleString('ja-JP');

  function reportChart(r) {
    const split = r.total.hiyari !== undefined; // 2026年12月より前の報告は、ヒヤリハットと事故を分けていない
    const mets = METRICS.filter(([k]) => (split ? k !== 'incidents' : k !== 'hiyari' && k !== 'jiko'));
    const met = mets.find(([k]) => k === state.metric) || mets[0];
    const [key, label, unit] = met;
    const byMonth = r.kind === 'year' && state.chart === 'month';
    const rows = byMonth
      ? r.months.map((m, i) => ({ name: `${Number(m.slice(5))}月`, v: r.monthly[i] ? r.monthly[i][key] : null })).filter((x) => x.v !== null && x.v !== undefined)
      : r.units.map((u) => ({ name: u.name, id: u.id, color: u.color, v: u[key] || 0 }));
    const max = Math.max(0, ...rows.map((x) => x.v));
    const top = rows.filter((x) => x.v === max);
    const find = !max ? `${label}は0${unit}です` : top.length > 3 ? `${label}がいちばん多いのは${top.length}${byMonth ? 'つの月' : 'ユニット'}（${num(max)}${unit}ずつ）` : `${label}がいちばん多いのは${top.map((x) => x.name).join('と')}（${num(max)}${unit}）`;
    return `<div class="cm-mets" role="group" aria-label="見る数">${mets.map(([k, l]) => `<button type="button" data-metric="${k}" aria-pressed="${k === key}">${l}<b>${num(r.total[k])}</b></button>`).join('')}</div>
      <div><div class="cm-find"><h3>${esc(find)}</h3>${r.kind === 'year' ? `<div class="st-seg">${[['unit', 'ユニットごと'], ['month', '月ごと']].map(([k, l]) => `<button type="button" data-chart="${k}" aria-pressed="${state.chart === k}">${l}</button>`).join('')}</div>` : ''}</div>
      ${rows.map((x) => `<div class="cm-row ${byMonth ? 'm' : ''} ${max && x.v === max && top.length <= 3 ? 'top' : ''}">${byMonth ? '' : fruit(x.id, x.color, 28)}<span>${esc(x.name)}</span><div class="t"><i style="width:${max ? (x.v / max) * 100 : 0}%"></i></div><span class="v">${num(x.v)}<small> ${unit}</small></span></div>`).join('')}</div>`;
  }
  const makeBtn = (label, cls) => `<button type="button" class="btn ${isArmed('make') ? 'armed' : cls}" id="cm-make">${isArmed('make') ? 'もう一度押す' : label}</button>`;
  const openLinks = (r, sub) => (r.status === 'error' ? '' : `<a class="btn ${sub ? 'sub' : ''}" href="/api/care/reports/${r.id}/view" target="_blank" rel="noopener" data-open="${r.id}">開いて印刷</a>${r.hasPdf ? `<a class="btn sub" href="/api/care/reports/${r.id}/file" target="_blank" rel="noopener" data-open="${r.id}">PDF</a>` : ''}`);
  const madeBy = (r) => `第${r.version}版・${esc(r.createdAt)}（${r.trigger === 'auto' ? '自動' : esc(r.createdBy) + 'が作成'}）`;
  const unreadTag = (r) => (!r.readAt && r.status !== 'error' ? '<span class="np-new">未読</span>' : '');
  function reportsView() {
    const s = state.reports;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const kind = state.makeKind;
    if (!periods(kind).includes(state.makePeriod)) state.makePeriod = firstPeriod(kind);
    const cur = state.makePeriod;
    const isMonth = kind === 'month';
    const unread = (k, p) => {
      const v = versionsOf(k, p)[0];
      return v && !v.readAt && v.status !== 'error' ? '・未読' : '';
    };
    const years = [...new Set(periods('month').map((p) => p.slice(0, 4)))];
    const opt = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
    const when = isMonth
      ? `<h2>2. 年と月をえらぶ</h2><div class="cm-when"><label>年<select id="cm-year" class="np-input">${years.map((y) => opt(y, `${y}年`, cur.startsWith(y))).join('')}</select></label>
          <label>月<select id="cm-period" class="np-input">${periods('month').filter((p) => p.startsWith(cur.slice(0, 4))).map((p) => opt(p, `${Number(p.slice(5))}月${p === s.now ? '（途中）' : ''}${unread('month', p)}`, p === cur)).join('')}</select></label></div>`
      : `<h2>2. 年度をえらぶ</h2><div class="cm-when one"><label>年度（4月〜3月）<select id="cm-period" class="np-input">${periods('year').map((p) => opt(p, `${p}年度${unread('year', p)}`, p === cur)).join('')}</select></label></div>`;
    const choose = `<div class="np-filters cm-choosebox"><div class="cm-choose"><div><h2>1. どちらの報告ですか</h2><div class="cm-kinds" role="group">${[['month', '月次報告', '1か月分'], ['year', '年度報告', '1年分']].map(([k, l, n]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}"><b>${l}</b><span>${n}</span></button>`).join('')}</div></div>
      <div>${when}</div></div>
      ${s.browser ? '' : '<p class="np-note">このサーバーにはPDFを作るブラウザ（Edge・Chrome）がありません。報告は、開いてから印刷できます。</p>'}</div>`;
    if (!cur) return choose + '<p class="np-empty">まだデータがありません</p>';
    const label = isMonth ? jaMonth(cur) : `${cur}年度`;
    const [main, ...old] = versionsOf(kind, cur);
    if (!main)
      return `${choose}<article class="np-card cm-none cm-rep-none"><h2>${esc(label)}の報告は、まだありません</h2><p class="np-note">${isMonth ? '作ると、この月の記録をまとめます。' : '作ると、できている月次報告をまとめます。'}</p>${makeBtn('報告を作る', '')}</article>`;
    const have = !isMonth && main.monthly ? main.monthly.filter(Boolean).length : 0;
    const meta = [isMonth ? (main.total ? `利用者 ${main.total.residents ?? '—'}名` : '') : `${cur}年4月〜${Number(cur) + 1}年3月（${have}か月分）`, madeBy(main)].filter(Boolean).join('・');
    const oldHtml = old.length ? `<details class="cm-old"><summary>前の版を見る（${old.length}）</summary>${old.map((r) => `<div class="cm-oldrow"><span>${madeBy(r)}${unreadTag(r)}</span><span class="np-actions" style="margin:0">${openLinks(r, true)}</span></div>`).join('')}</details>` : '';
    return `${choose}<article class="np-card cm-rep">
      <div class="cm-rhead"><div><h2 class="cm-rlabel">${esc(label)}${isMonth && cur === s.now ? '（途中）' : ''} ${unreadTag(main)}</h2><div class="cm-rmeta">${meta}</div></div>
        <div class="np-actions">${makeBtn('作り直す', 'line')}${openLinks(main)}</div></div>
      ${main.status === 'error' ? `<p class="np-err">報告を作れませんでした：${esc(main.error)}</p>` : ''}
      ${main.total && main.units ? reportChart(main) : ''}
      ${main.readAt ? `<div class="np-by">読んだ：${esc(main.readAt)}　${esc(main.readBy)}</div>` : ''}
      <p class="np-note" style="margin:0">${isMonth ? '月次報告は、毎月1日に前の月の分を自動で作ります。' : '年度報告は、4月1日に自動で作ります。'}作り直すと新しい版ができ、前の版も残ります。</p>
      ${oldHtml}</article>`;
  }

  // ---------- 退所者 ----------
  const unitFilter = (list, counts) => unitBar([{ id: '', name: '全ユニット' }, ...list].map((u) => ({ ...u, n: counts ? counts[u.id || 'all'] || 0 : undefined })), state.unit, 'unit');
  function personCard(p) {
    const body = `${fruit(p.fromUnit, p.color, 40)}<span><b>${esc(p.name)} 様</b><small>${esc(p.fromUnitName)}${p.room ? `・${esc(p.room)}` : ''}・退所 ${esc(dayLabel(isoDay(p.dischargedAt)))}</small><small>記録 ${p.notes}・看護 ${p.nurseMemos + p.nurseTasks}・写真と動画 ${p.photos + p.videos}・${esc(size(p.bytes))}</small></span>`;
    if (!p.cmDeletedAt) return `<article class="cm-pcard"><button type="button" class="cm-popen" data-person="${esc(p.id)}">${body}<em>開く ›</em></button></article>`;
    return `<article class="cm-pcard cm-intrash"><div class="cm-popen">${body}</div>
      <div class="cm-trash"><b>ゴミ箱に入っています</b>${p.waitingReport ? `${esc(jaMonth(isoDay(p.dischargedAt).slice(0, 7)))}の月次報告ができるまで、完全には消しません。` : `あと${daysLeft(p.expiresAt)}日で完全に消えます（${esc(dayLabel(isoDay(p.expiresAt)))}）。`}
        <div class="np-actions"><button type="button" class="btn sub" data-restore="${esc(p.id)}">ゴミ箱から戻す</button></div></div></article>`;
  }
  const plain = (x) => String(x || '').normalize('NFKC').replace(/\s/g, '').toLowerCase();
  function archiveList() {
    const q = plain(state.q);
    const list = state.archive.people.filter((p) => (!state.unit || p.fromUnit === state.unit) && (!q || plain(p.name + p.room).includes(q)));
    if (!list.length) return `<p class="np-empty">${state.archive.people.length ? '見つかりません。ユニットか、さがす言葉を変えてください' : '退所者はいません'}</p>`;
    return `<div class="cm-list">${list.map(personCard).join('')}</div>`;
  }
  function archiveView() {
    const s = state.archive;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    if (state.person) return personView();
    const counts = { all: s.people.length };
    for (const p of s.people) counts[p.fromUnit] = (counts[p.fromUnit] || 0) + 1;
    return `<div class="np-filters">${unitFilter(s.units, counts)}
      <label style="font-size:16px;font-weight:700">名前か部屋の番号でさがす<input type="search" id="cm-q" value="${esc(state.q)}" autocomplete="off" style="margin-top:4px"></label>
      <p class="np-note">見るだけです。記録を直すことはできません。</p></div><div id="cm-alist">${archiveList()}</div>`;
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
      <div class="np-mhead"><span class="np-when">${esc(dayLabel(n.date))}${n.time ? ' ' + esc(n.time) : ''}</span><span class="np-cat">${esc(n.category)}</span>${n.important ? '<span class="np-new">重要</span>' : ''}</div>
      <div class="np-text">${esc(n.text)}</div>
      ${(n.media || []).length ? `<div class="np-photos">${n.media.map((m) => thumb(m.file, unitMedia(m.file))).join('')}</div>` : ''}
      ${n.mediaRemoved ? `<div class="np-note">（写真・動画 ${n.mediaRemoved}件は削除済み）</div>` : ''}
      <div class="np-by">記入：${esc(n.author || '')}</div>
    </div>`;
  }
  function eventRow(e) {
    const rep = e.repeat === 'weekly' ? '（毎週）' : e.repeat === 'monthly' ? '（毎月）' : '';
    return `<div class="np-memo cm-note"><div class="np-mhead"><span class="np-cat">予定</span><span class="np-when">${esc(dayLabel(e.date))}${e.time ? ' ' + esc(e.time) : ''}${rep}</span></div><div class="np-text">${esc(e.title)}${e.memo ? '\n' + esc(e.memo) : ''}</div></div>`;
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
    const head = `<button type="button" class="btn sub st-back" data-back="1">← 一覧にもどる</button>`;
    if (!ps.detail) return head + '<p class="np-empty">読み込み中…</p>';
    const p = ps.detail.person;
    const d = ps.detail;
    const subs = [['unit', `ユニットの記録（${p.notes}）`], ['nurse', `看護の記録（${p.nurseMemos + p.nurseTasks}）`], ['photo', `写真・動画（${p.photos + p.videos}）`]];
    const facts = [['記録', p.notes], ['予定', p.events], ['看護のメモ', p.nurseMemos], ['看護の作業', p.nurseTasks], ['写真', p.photos], ['動画', p.videos]];
    let h = head + `<article class="np-card">
      <div class="st-who">${fruit(p.fromUnit, p.color, 44)}<div><h2>${esc(p.name)} 様</h2><div class="np-room">${esc(p.fromUnitName)}${p.room ? `・${esc(p.room)}` : ''}・${esc(size(p.bytes))}</div></div></div>
      <div class="cm-facts2">${facts.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
      <div class="np-by">退所：${esc(isoFull(p.dischargedAt))}${p.dischargedBy ? `（${esc(p.dischargedBy)}）` : ''}${p.createdAt ? `<br>登録：${esc(dayLabel(isoDay(p.createdAt)))}` : ''}</div>
      ${p.retentionLocked ? `<p class="np-note cm-lock">${lockText(p)}</p>` : ''}
      <div class="np-actions"><button type="button" class="btn" data-readmit="1">再入所</button>
        <button type="button" class="btn cm-danger ${isArmed('trash') ? 'armed' : ''}" data-trash="1" ${p.retentionLocked ? 'disabled' : ''}>${isArmed('trash') ? 'もう一度押すとゴミ箱へ' : 'すべて削除'}</button></div>
      <p class="np-note">「すべて削除」で、記録と写真をゴミ箱へ移します。30日たち、退所した月の月次報告ができてから、完全に消えます。それまでは戻せます。</p>
    </article>
    <div class="cm-subtabs" role="tablist">${subs.map(([k, l]) => `<button type="button" role="tab" data-sub="${k}" aria-pressed="${ps.sub === k}">${esc(l)}</button>`).join('')}</div>`;
    if (ps.sub === 'unit') {
      h += d.notes.length ? byMonth(d.notes, (n) => n.date, noteRow) : '<p class="np-empty">ユニットの記録はありません</p>';
      if (d.events.length) h += `<h3 class="cm-year">予定（${d.events.length}）</h3>` + d.events.map(eventRow).join('');
    } else if (ps.sub === 'nurse') {
      h += '<h3 class="cm-year">看護のメモ</h3>' + (d.nurse.memos.length ? byMonth(d.nurse.memos, (m) => m.createdAt, memoRow) : '<p class="np-note">ありません</p>');
      h += '<h3 class="cm-year">看護の作業（履歴）</h3>' + (d.nurse.tasks.length ? byMonth(d.nurse.tasks, (t) => t.startDate, taskRow) : '<p class="np-note">ありません</p>');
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
          ${p.retentionLocked ? `<p class="np-note cm-lock">${lockText(p)}</p>` : ''}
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
    const same = Number(v) === s.retentionYears;
    const log = s.log.length
      ? `<ul class="cm-log">${s.log.map((x) => `<li>${esc(isoFull(x.at))}　${esc(x.from)}年 → ${esc(x.to)}年${x.by ? `（${esc(x.by)}）` : ''}</li>`).join('')}</ul>`
      : '<p class="np-note">まだ変えていません（はじめの設定のままです）。</p>';
    return `<article class="np-card cm-set">
      <div><h2 class="cm-h2" style="margin:0">退所した方の記録を、何年残しますか</h2>
      <p class="np-note">この年数がすぎるまで、記録と写真は消せません。はじめは${s.default}年です。${s.min}年（国の基準）より短くはできません。</p></div>
      <div class="cm-years" id="cm-years" role="group" aria-label="年数">${opts.map((y) => `<button type="button" class="np-pick" data-years="${y}" aria-pressed="${y === Number(v)}">${y}年</button>`).join('')}</div>
      <div class="np-actions"><button type="button" class="btn ${isArmed('years') ? 'armed' : ''}" id="cm-years-save" ${same ? 'disabled' : ''}>${isArmed('years') ? 'もう一度押す' : same ? `今は${s.retentionYears}年です` : '保存する'}</button></div>
      <p class="np-note">変える前に、市町村の条例で決まっている年数を、施設の担当者に確かめてください。</p>
      <h3 class="cm-loghead">変えた記録</h3>${log}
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
    // ペアごとにならべる（相手がいないユニットは1つだけ）
    const seen = new Set();
    const sets = [];
    for (const u of units) {
      if (seen.has(u.id)) continue;
      const mate = units.find((x) => x.id === m[u.id]);
      seen.add(u.id);
      if (mate) seen.add(mate.id);
      sets.push([u, mate]);
    }
    const pick = state.pairPick;
    const btn = (u) => `<button type="button" data-pairpick="${esc(u.id)}" aria-pressed="${pick === u.id}">${fruit(u.id, u.color, 32)}${esc(u.name)}</button>`;
    const rows = `<div class="cm-hint ${pick ? 'on' : ''}" role="status">${pick ? `${esc(nameOf(pick))}とペアにするユニットを押してください。` : '変えるときは、ペアにしたいユニットを2つ押します。'}</div>
      <div class="cm-pairgrid">${sets.map(([a, b]) => `<div class="cm-pair">${btn(a)}${b ? btn(b) : '<p>ペアなし</p>'}</div>`).join('')}</div>
      ${pick && m[pick] ? `<div class="np-actions"><button type="button" class="btn sub" data-unpair="1">${esc(nameOf(pick))}のペアをはずす</button></div>` : ''}`;
    const log = (s.pairLog || []).length
      ? `<ul class="cm-log">${s.pairLog.map((x) => `<li>${esc(isoFull(x.at))}${x.by ? `（${esc(x.by)}）` : ''}</li>`).join('')}</ul>`
      : '<p class="np-note">まだ変えていません。</p>';
    return `<article class="np-card cm-set cm-pairs">
      <div><h2 class="cm-h2" style="margin:0">夜勤のペア</h2>
      <p class="np-note">ユニットのアカウントが見られるのは、自分のユニットとペアのユニットだけです。ペアの相手の記録は、見る・書く・自分が書いたものを直すことができます。消すことはできません。</p></div>
      ${rows}
      <div class="np-actions"><button type="button" class="btn ${isArmed('pairs') ? 'armed' : ''}" id="cm-pairs-save" ${state.pairsDraft ? '' : 'disabled'}>${isArmed('pairs') ? 'もう一度押す' : state.pairsDraft ? 'ペアを保存する' : '変えていません'}</button>
        ${state.pairsDraft ? '<button type="button" class="btn sub" id="cm-pairs-reset">やめる</button>' : ''}</div>
      <h3 class="cm-loghead">変えた記録</h3>${log}
    </article>`;
  }

  // ---------- アカウント（名前を変える・パスワードをリセットする） ----------
  // ・リセットすると、仮のパスワード（6けたの数字）を作って、この画面に出す。本人に口で伝える
  // ・その人は全部の端末でログアウトになり、次のログインで、自分のパスワードに変えるまで何も開けない
  // ・自分（ケアマネジャー）のパスワードは「自分のパスワードを変える」から。忘れたときはサーバーのパソコンの reset-password.bat
  const ROLE = { unit: 'ユニット', nurse: '看護師', care: 'ケアマネジャー' };
  function accountsView() {
    const list = state.accounts;
    if (!list) return '<p class="np-empty">読み込み中…</p>';
    const row = (a) => {
      const self = a.role === 'care';
      const icon = a.role === 'unit' ? fruit(a.unit, '', 32) : `<span class="cm-acic" aria-hidden="true">${a.role === 'nurse' ? '看' : 'ケ'}</span>`;
      const temp = state.tempPw && state.tempPw.id === a.id
        ? `<div class="cm-temp" role="status">仮のパスワード：<b>${esc(state.tempPw.pw)}</b><span>本人に口で伝えてください。紙に書いて置かないでください。次のログインで、本人が新しいパスワードを決めます。</span><button type="button" class="btn sub" data-tempclose="1">伝えたので閉じる</button></div>`
        : '';
      const reset = self
        ? '<a class="btn sub" href="/account.html">自分のパスワードを変える</a>'
        : `<button type="button" class="btn sub ${isArmed('reset:' + a.id) ? 'armed' : ''}" data-acreset="${esc(a.id)}">${isArmed('reset:' + a.id) ? 'もう一度押すとリセット' : 'パスワードをリセット'}</button>`;
      return `<div class="cm-acrow">
        <div class="cm-acwho">${icon}<div><div class="cm-acid">ID：${esc(a.id)}　<span>${esc(ROLE[a.role] || a.role)}</span></div>
          ${a.mustChange ? '<span class="cm-st warn">仮のパスワードのまま</span>' : '<span class="cm-st ok">本人のパスワード</span>'}</div></div>
        <label class="cm-acname"><span>名前</span><input class="np-input" data-acname="${esc(a.id)}" value="${esc(a.name)}" maxlength="40"></label>
        <div class="np-actions"><button type="button" class="btn line" data-acsave="${esc(a.id)}">名前を保存</button>${reset}</div>
        ${temp}
      </div>`;
    };
    return `<article class="np-card cm-set cm-accounts">
      <div><h2 class="cm-h2" style="margin:0">アカウントの管理</h2>
      <p class="np-note">名前を変えたり、パスワードを忘れた人のパスワードをリセットしたりします。リセットすると、その人はすべての端末からログアウトし、仮のパスワードでログインしたあと、自分のパスワードを決めます。</p></div>
      ${list.map(row).join('')}
      <p class="np-note">ケアマネジャーが自分のパスワードを忘れたとき：サーバーのパソコンで <b>reset-password.bat</b> をダブルクリックします（そのパソコンは Windows のパスワードで鍵をかけておきます）。</p>
    </article>`;
  }
  async function rootJson(path, opts = {}) {
    const res = await fetch('/api/' + path, {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'エラーが起きました');
    return data;
  }
  // 仮のパスワード：6けたの数字（0 から始まらない）
  function makeTemp() {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return String(100000 + (a[0] % 900000));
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
        ? `<details class="cm-month"><summary>修正の記録（${x.history.length}回）</summary>${[...x.history].reverse().map((h) => `<div class="np-memo cm-note"><div class="np-mhead"><span class="np-when">${esc(isoFull(h.at))}</span><span class="np-cat">${esc(h.byName || '')} が修正</span></div><div class="np-text">直す前：${esc((h.before && h.before.text) || '')}</div></div>`).join('')}</details>`
        : '';
      return `<article class="np-card cm-del">
        <div class="np-chead">${unitTag(x.unit, x.unitName, x.color)}${x.patient ? `<span class="np-name">${esc(x.patient)} 様</span>` : ''}<span class="np-cat">${esc(x.category || '')}</span><span class="np-when">${esc(dayLabel(x.date))}${x.time ? ' ' + esc(x.time) : ''}</span></div>
        <div class="np-text">${esc(x.text)}</div>
        ${x.media ? `<div class="np-note">写真・動画 ${x.media}件</div>` : ''}
        <div class="np-by">書いた人：${esc(x.author || '—')}<br>消した人：${esc(x.deletedBy || '—')}（${esc(isoFull(x.deletedAt))}）</div>
        <div class="np-mhead">${st}</div>${hist}
      </article>`;
    };
    return `<div class="np-filters">${unitFilter(s.units, counts)}<p class="np-note">ユニットで消した記録と予定は、ここに残ります。だれが、いつ消したかを見られます。ここでは直したり、消したりできません。${s.total > s.items.length ? `新しい${s.items.length}件を表示しています（全部で${s.total}件）。` : ''}</p></div>` + (list.map(card).join('') || '<article class="np-card cm-none"><h2>消された記録はありません</h2></article>');
  }

  // ---------- ユニット移動 ----------
  function moveView() {
    const s = state.residents;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const mv = state.mv;
    const from = s.units.find((u) => u.id === mv.from) || s.units.find((u) => u.people.length) || s.units[0];
    if (!from) return '<p class="np-empty">ユニットがありません</p>';
    mv.from = from.id;
    const p = from.people.find((x) => x.id === mv.id);
    if (!p) mv.id = '';
    let to = s.units.find((u) => u.id === mv.to && u.id !== from.id && u.free.length);
    if (!to) mv.to = '';
    else if (!to.free.includes(mv.slot)) mv.slot = to.free[0];
    const ready = p && to;
    const text = ready ? `${p.name} 様：${from.name} → ${to.name}` : p ? `${p.name} 様の行き先をえらんでください` : 'まず、名前をえらんでください';
    return `<div class="cm-move">
      <section class="np-card cm-mfrom"><h2>1. だれが移りますか</h2>
        <div class="np-grid">${s.units.map((u) => `<button type="button" class="np-pick" data-mfrom="${esc(u.id)}" aria-pressed="${u.id === from.id}">${fruit(u.id, u.color)}${esc(u.name)}</button>`).join('')}</div>
        <div class="cm-people">${from.people.map((x) => `<button type="button" data-move="${esc(x.id)}" aria-pressed="${x.id === mv.id}"><span>${esc(x.name)} 様</span><small>${x.room ? esc(x.room) : `No.${x.slot}`}</small></button>`).join('') || '<p class="np-note">入所中の方はいません</p>'}</div></section>
      <section class="np-card cm-mto" id="cm-mto"><h2>2. どこへ移りますか</h2>
        <div class="cm-dest">${s.units.map((u) => `<button type="button" class="np-pick" data-mto="${esc(u.id)}" aria-pressed="${u.id === mv.to}" ${u.id === from.id || !u.free.length ? 'disabled' : ''}>${fruit(u.id, u.color, 34)}<span>${esc(u.name)}<small>${u.id === from.id ? '今ここ' : u.free.length ? `空き ${u.free.length}名` : '空きなし'}</small></span></button>`).join('')}</div>
        <div class="cm-sure" role="status"><b>${esc(text)}</b>
          ${ready ? `<span>${esc(from.name)}は${from.people.length}名から${from.people.length - 1}名、${esc(to.name)}は${to.people.length}名から${to.people.length + 1}名になります。</span>
          <div class="cm-slots"><span>枠の番号</span>${to.free.map((n) => `<button type="button" class="np-pick" data-mslot="${n}" aria-pressed="${n === mv.slot}">${n}</button>`).join('')}</div>` : ''}
          <button type="button" class="btn" data-domove="1" ${ready && !mv.busy ? '' : 'disabled'}>${mv.busy ? '移しています…' : '移動する'}</button></div>
        <p class="np-note" style="margin:0">記録・予定・写真・看護の記録もいっしょに移ります。移す前に、自動でバックアップを取ります。</p></section></div>`;
  }
  async function doMove(body, name, undo) {
    state.mv.busy = true;
    render();
    try {
      const units = state.residents.units;
      await api('move', { method: 'POST', body });
      const toName = (units.find((u) => u.id === body.to) || {}).name;
      state.undoMove = undo ? { body: undo, name } : null;
      state.mv = { from: body.to, id: '', to: '', slot: 0 };
      toast(undo ? `${name} 様が${toName}へ移りました` : `${name} 様を${toName}へもどしました`, Boolean(undo));
    } catch (err) {
      state.mv.busy = false;
      toast(err.message);
    }
    await load();
  }

  // ---------- 再入所の画面 ----------
  function openSheet(sheet) {
    state.sheet = Object.assign({ error: '' }, sheet);
    $('#cm-back').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet();
  }
  function closeSheet() {
    state.sheet = null;
    $('#cm-back').hidden = true;
    $('#cm-sheet').innerHTML = '';
    document.body.style.overflow = '';
  }
  function renderSheet() {
    const sh = state.sheet;
    if (!sh) return;
    const units = sh.units.filter((u) => u.id !== sh.exclude);
    const u = units.find((x) => x.id === sh.unit);
    if (u && !u.free.includes(sh.slot)) sh.slot = u.free[0] || 0;
    $('#cm-sheet').innerHTML = `<div class="st-shead"><h2>${esc(sh.title)}</h2><button type="button" class="kt-inline" data-tour-help="">使い方</button></div>
      <div class="st-form"><div style="font-size:22px;font-weight:700">${esc(sh.name)} 様</div>
      <div class="np-step"><b>1. どのユニットに入りますか</b><div class="cm-dest">${units
        .map((x) => `<button type="button" class="np-pick" data-sunit="${esc(x.id)}" aria-pressed="${x.id === sh.unit}" ${x.free.length ? '' : 'disabled'}>${fruit(x.id, x.color, 34)}<span>${esc(x.name)}<small>${x.free.length ? `空き ${x.free.length}名` : '空きなし'}</small></span></button>`)
        .join('')}</div></div>
      ${u ? `<div class="np-step"><b>2. 枠の番号</b><div class="np-chips">${u.free.map((n) => `<button type="button" class="np-pick" data-sslot="${n}" aria-pressed="${n === sh.slot}">${n}</button>`).join('')}</div></div>` : ''}
      ${sh.note ? `<p class="np-note">${esc(sh.note)}</p>` : ''}</div>
      ${sh.error ? `<p class="np-err">${esc(sh.error)}</p>` : ''}
      <div class="st-foot"><div><span class="ok">${u && sh.slot ? `${esc(u.name)}の${sh.slot}番に入ります` : ''}</span><button type="button" class="btn sub" data-cancel="1">やめる</button><button type="button" class="btn" data-ssave="1" ${u && sh.slot ? '' : 'disabled'}>${esc(sh.ok)}</button></div></div>`;
  }
  async function saveSheet() {
    const sh = state.sheet;
    try {
      await api(`archive/${sh.id}/readmit`, { method: 'POST', body: { unit: sh.unit, slot: sh.slot } });
      toast('再入所しました（記録はユニットに戻りました）');
      state.person = null;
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
    document.body.classList.toggle('fbtab', fbTab);
    if (fbTab && !$('#cm-fb iframe')) {
      const f = document.createElement('iframe');
      f.title = 'ご意見ボックス';
      // このページと同じ色・文字にする（ユニットが開くご意見ボックスは、そのまま）
      f.addEventListener('load', () => {
        const link = f.contentDocument.createElement('link');
        link.rel = 'stylesheet';
        link.href = '/feedback-staff.css';
        f.contentDocument.head.append(link);
      });
      f.src = '/feedback.html?embed=1';
      $('#cm-fb').append(f);
    }
    $('#cm-fbadge').hidden = !state.fbNew;
    $('#cm-fbadge').textContent = state.fbNew || '';
    if (fbTab) return;
    $('#cm-main').innerHTML = state.tab === 'reports' ? reportsView() : state.tab === 'archive' ? archiveView() : state.tab === 'settings' ? settingsView() : state.tab === 'deleted' ? deletedView() : state.tab === 'accounts' ? accountsView() : moveView();
  }
  async function load() {
    try {
      const [reports, archive, residents, settings, deleted] = await Promise.all([api('reports'), api('archive'), api('residents'), api('settings'), api('deleted')]);
      Object.assign(state, { reports, archive, residents, settings, deleted });
      state.accounts = await rootJson('accounts').catch(() => state.accounts);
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
    if (d.undomove) {
      const u = state.undoMove;
      $('#toast').hidden = true;
      return u && doMove(u.body, u.name);
    }
    if (d.kind || d.metric || d.chart) {
      if (d.kind) Object.assign(state, { makeKind: d.kind, makePeriod: '', armed: null });
      if (d.metric) state.metric = d.metric;
      if (d.chart) state.chart = d.chart;
      return render();
    }
    if (d.tab) {
      state.tab = d.tab;
      state.person = null;
      state.q = '';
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
    if (d.years) {
      state.yearsInput = Number(d.years);
      return render();
    }
    if (d.pairpick || d.unpair) {
      // 2つ押すとペアになる。前の相手どうしは、残ったもの同士でペアにする
      const a = state.pairPick;
      const b = d.pairpick;
      if (b && !a) state.pairPick = b;
      else {
        state.pairPick = '';
        const m = { ...pairMap() };
        if (d.unpair || (b !== a && m[a] !== b)) {
          const oldA = m[a];
          const oldB = b && m[b];
          for (const x of [a, b, oldA, oldB]) if (x) delete m[x];
          if (b) Object.assign(m, { [a]: b, [b]: a });
          if (b && oldA && oldB) Object.assign(m, { [oldA]: oldB, [oldB]: oldA });
          state.pairsDraft = m;
        }
      }
      return render();
    }
    if (el.id === 'cm-pairs-reset') {
      state.pairsDraft = null;
      state.pairPick = '';
      return render();
    }
    if (el.dataset.tempclose) {
      state.tempPw = null;
      return render();
    }
    if (el.dataset.acsave) {
      const id = el.dataset.acsave;
      const input = document.querySelector(`[data-acname="${CSS.escape(id)}"]`);
      try {
        await rootJson('accounts/' + encodeURIComponent(id), { method: 'PUT', body: { name: input.value } });
        toast('名前を保存しました');
      } catch (err) {
        toast(err.message);
      }
      return load();
    }
    if (el.dataset.acreset) {
      const id = el.dataset.acreset;
      if (!armed('reset:' + id)) return;
      const pw = makeTemp();
      try {
        await rootJson('accounts/' + encodeURIComponent(id), { method: 'PUT', body: { password: pw } });
        state.tempPw = { id, pw };
        toast('パスワードをリセットしました');
      } catch (err) {
        toast(err.message);
      }
      return load();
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
      return openSheet({ kind: 'readmit', id: p.id, name: p.name, title: '再入所', ok: '再入所する', units, unit: home ? home.id : '', slot: home ? (home.free.includes(p.fromSlot) ? p.fromSlot : home.free[0]) : 0, note: '記録・予定・写真・看護の記録は、えらんだユニットに戻ります。ユニットからまた見えるようになります。' });
    }
    if (d.mfrom) {
      state.mv = { from: d.mfrom, id: '', to: '', slot: 0 };
      return render();
    }
    if (d.move) {
      state.mv.id = d.move;
      render();
      if (window.innerWidth <= 720) $('#cm-mto').scrollIntoView({ block: 'start' });
      return;
    }
    if (d.mto) {
      Object.assign(state.mv, { to: d.mto, slot: 0 });
      return render();
    }
    if (d.mslot) {
      state.mv.slot = Number(d.mslot);
      return render();
    }
    if (d.domove) {
      const mv = state.mv;
      const p = state.residents.units.find((u) => u.id === mv.from).people.find((x) => x.id === mv.id);
      return doMove({ from: mv.from, patientId: p.id, to: mv.to, slot: mv.slot }, p.name, { from: mv.to, patientId: p.id, to: mv.from, slot: p.slot });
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
    if (e.target.dataset.selFor === 'unit') {
      state.unit = e.target.value;
      return render();
    }
    if (e.target.id === 'cm-year') {
      state.makePeriod = firstPeriod('month', e.target.value);
      return render();
    }
    if (e.target.id === 'cm-period') {
      state.makePeriod = e.target.value;
      render();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'cm-q') return;
    state.q = e.target.value;
    $('#cm-alist').innerHTML = archiveList();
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
    const typing = document.activeElement && ['INPUT', 'SELECT'].includes(document.activeElement.tagName);
    if (!typing && !state.sheet && !state.person && !state.mv.id && !state.pairPick && !state.armed && state.yearsInput == null && !state.pairsDraft && state.tab !== 'feedback' && !state.tempPw) load();
  }, 30000);
})();
