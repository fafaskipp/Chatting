'use strict';
// 看護師ページ（看護師アカウントだけ）— チェックリスト・メモ・履歴
// ・画面の文字は日本語だけ（このページは i18n を使わない）
// ・記入者の名前は端末に覚え、nurse.json の時刻（はじめは 7:00 と 20:00）をすぎたら消す
// ・実施済みは1回押すと記録。取り消しは、もう一度ずつ2回押す（まちがい防止）
// ・作業を終える（治癒・中止）ときも2回押す。作業もメモも消さない
// ・写真は何枚でもまとめて送れる。送ったあと「保存する」を押すまでは、作業につかない（使わなかった写真は1日で消える）
(function () {
  const AUTHOR_KEY = 'kaigo-nurse-author-v2';
  const NAMES_KEY = 'kaigo-nurse-names'; // この端末で使った名前（押すだけでえらべるように）
  const { fruit, unitBar } = window.StaffUI;
  const TABS = { check: 'チェックリスト', memo: 'メモ', history: '履歴' };
  const REPEATS = [['daily', '毎日（終了まで）'], ['today', '今日のみ'], ['3d', '3日間'], ['1w', '1週間']];
  const ARM_MS = 3500; // 2回目を押すまでの時間

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const state = {
    tab: 'check',
    board: null,
    cat: '', // チェックリストの分類（空＝すべて）
    checkUnit: '', // チェックリストのユニット（空＝全ユニット）
    memos: null,
    memoUnit: '',
    history: null,
    histUnit: '',
    open: {}, // 「もっと見る」で開いた人 → 全部の一覧
    sheet: null, // 入力の画面の中身
    armed: null, // { key, until } 2回押しの1回目
    author: '',
    order: 'time', // チェックリストのならべ方（time：時間の順、unit：ユニットの順）
    shut: { done: true }, // とじているまとまり
    detail: null, // くわしく見ている作業・メモ・履歴 { kind, id, item, pend, mode, a, b }
    view: null, // 大きく見ている写真 { list, i }
    sending: null, // 写真を送っている途中 { n, all }
  };

  // ---------- 小さな道具 ----------
  function toast(msg, undoId) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${undoId ? `<button type="button" data-undo="${esc(undoId)}">元にもどす</button>` : ''}`;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), undoId ? 7000 : 3200);
  }
  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch('/api/nurse/' + path, {
        method: opts.method || 'GET',
        cache: 'no-store',
        headers: opts.body ? { 'Content-Type': 'application/json' } : {},
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new Error('サーバーにつながりません。Wi-Fi を確認してください');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      location.href = '/login.html';
      throw new Error('ログインしてください');
    }
    if (res.status === 403) {
      location.href = '/';
      throw new Error(data.error || 'この画面は使えません');
    }
    if (!res.ok) throw new Error(data.error || 'うまく保存できませんでした');
    return data;
  }
  const thisYear = () => (state.board ? state.board.today.slice(0, 4) : String(new Date().getFullYear()));
  // 'YYYY-MM-DD HH:mm' → 'MM/DD HH:mm'（今年でなければ年もつける）
  function fmt(dt, withTime = true) {
    if (!dt) return '';
    const [d, t] = String(dt).split(' ');
    const [y, m, day] = d.split('-');
    const md = `${m}/${day}`;
    const date = y === thisYear() ? md : `${y}/${md}`;
    return withTime && t ? `${date} ${t}` : date;
  }
  const photoUrl = (f) => '/api/nurse/uploads/' + encodeURIComponent(f);
  const unitOf = (id) => (state.board ? state.board.units.find((u) => u.id === id) : null) || { id, name: id, color: '#999' };
  const slotLabel = (t) => (t.slot === 'time' ? t.time : state.board.config.slots[t.slot].label);
  const repeatLabel = (t) => {
    if (t.repeat === 'daily') return '毎日';
    if (t.repeat === 'today') return '今日のみ';
    return `${t.repeat === '3d' ? '3日間' : '1週間'}（〜${fmt(t.untilDate, false)}）`;
  };

  // ---------- 記入者 ----------
  function lastReset(times) {
    // いまより前で、いちばん近い「消す時刻」
    const now = new Date();
    let best = 0;
    for (const back of [0, 1]) {
      for (const hm of times) {
        const [h, m] = hm.split(':').map(Number);
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, h, m);
        if (d <= now && d.getTime() > best) best = d.getTime();
      }
    }
    return best;
  }
  function readAuthor() {
    try {
      const v = JSON.parse(localStorage.getItem(AUTHOR_KEY) || 'null');
      if (!v || !v.name) return '';
      const times = state.board ? state.board.config.authorResetTimes : [];
      if (times.length && v.at < lastReset(times)) {
        localStorage.removeItem(AUTHOR_KEY);
        return '';
      }
      return v.name;
    } catch {
      return '';
    }
  }
  function writeAuthor(name) {
    try {
      if (name) localStorage.setItem(AUTHOR_KEY, JSON.stringify({ name, at: Date.now() }));
      else localStorage.removeItem(AUTHOR_KEY);
    } catch {}
  }
  const author = () => state.author;
  function showAuthor() {
    $('#np-author').classList.toggle('empty', !author());
    $('#np-who').textContent = author() ? `記入者：${author()}（変える）` : '記入者：まだです。押してえらぶ';
  }
  const names = () => {
    try {
      const v = JSON.parse(localStorage.getItem(NAMES_KEY) || '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, 9) : [];
    } catch {
      return [];
    }
  };
  function setAuthor(name) {
    state.author = name;
    writeAuthor(name);
    try {
      localStorage.setItem(NAMES_KEY, JSON.stringify([name, ...names().filter((x) => x !== name)].slice(0, 9)));
    } catch {}
    showAuthor();
    const next = askName.next;
    closePop();
    renderSheet();
    if (next) next();
  }
  // 時刻をすぎたら名前を消す（1分ごとに見る）
  function checkAuthorReset() {
    const name = readAuthor();
    if (name === state.author) return;
    state.author = name;
    showAuthor();
    if (!name) renderSheet();
  }
  // 名前をえらぶ窓。next：えらんだあとに続けてすること
  // required：このページを開いたとき。だれが書くかを、毎回たしかめる（やめるボタンなし。Esc でも閉じない）
  function askName(next, required) {
    askName.next = next || null;
    askName.required = Boolean(required);
    const list = names();
    const cur = author();
    const keep = required && cur ? `<p class="np-note" style="margin:0">今の記入者は <b>${esc(cur)}</b> です。あなたですか？</p>
      <div class="np-actions" style="justify-content:flex-start"><button type="button" class="btn" data-name="${esc(cur)}" data-nofurigana>はい、${esc(cur)} です</button></div>
      <p class="np-note" style="margin:0">ちがうときは、下から自分の名前をえらんでください。</p>` : '';
    const others = list.filter((n) => !(required && n === cur));
    $('#np-pop').innerHTML = `<section role="dialog" aria-modal="true" aria-label="記入者をえらぶ"><h2>${required ? '記入者（あなたの名前）をえらんでください' : 'あなたの名前は？'}</h2>
      ${required && !cur ? '<p class="np-note" style="margin:0">チェックリストやメモに、だれがしたかを残すためです。</p>' : ''}
      ${keep}
      ${others.length ? `<div class="st-names">${others.map((n) => `<button type="button" class="btn line" data-name="${esc(n)}" data-nofurigana>${esc(n)}</button>`).join('')}</div>` : ''}
      <label>${list.length ? 'ここにない人は、名前を書く' : '名前を書く（次からは押すだけでえらべます）'}<input id="np-newname" class="np-input" maxlength="30" autocomplete="off"></label>
      <div class="np-actions">${required ? '' : '<button type="button" class="btn sub" data-popclose>やめる</button>'}<button type="button" class="btn" data-nameok>この名前にする</button></div></section>`;
    $('#np-pop').hidden = false;
    if (!list.length) $('#np-newname').focus();
  }
  function closePop() {
    askName.next = null;
    askName.required = false;
    leave.next = null;
    $('#np-pop').hidden = true;
    $('#np-pop').innerHTML = '';
  }
  function needAuthor(next) {
    if (author()) return author();
    askName(next);
    throw Object.assign(new Error('記入者'), { quiet: true });
  }
  // 保存していないものがあれば、やめてよいか確かめる
  function leave(next) {
    const s = state.sheet;
    const pend = state.detail && state.detail.pend.length;
    if (!(s && s.dirty) && !(!s && pend)) return next();
    leave.next = next;
    $('#np-pop').innerHTML = `<section role="dialog" aria-modal="true" aria-label="確かめる"><h2>${s ? '書いた内容を保存していません' : `写真${pend}枚を保存していません`}</h2>
      <div class="np-actions"><button type="button" class="btn sub" data-leave>保存しないでやめる</button><button type="button" class="btn" data-popclose>画面にもどる</button></div></section>`;
    $('#np-pop').hidden = false;
  }

  // ---------- 2回押し ----------
  function armed(key) {
    return state.armed && state.armed.key === key && Date.now() < state.armed.until;
  }
  function arm(key, msg) {
    state.armed = { key, until: Date.now() + ARM_MS };
    toast(msg);
    clearTimeout(arm.t);
    arm.t = setTimeout(() => {
      if (state.armed && state.armed.key === key) {
        state.armed = null;
        render();
      }
    }, ARM_MS + 50);
  }

  // ---------- 写真 ----------
  async function shrinkImage(file) {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size < 800 * 1024) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
    } catch {
      return file;
    }
  }
  async function upload(file) {
    const small = await shrinkImage(file);
    let res;
    try {
      res = await fetch('/api/nurse/upload', { method: 'POST', headers: { 'x-filename': encodeURIComponent(small.name || 'photo.jpg') }, body: small });
    } catch {
      throw new Error('写真を送れませんでした');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '写真を送れませんでした');
    return data.file;
  }
  const nowStamp = () => {
    const n = new Date();
    const z = (x) => String(x).padStart(2, '0');
    return `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())} ${z(n.getHours())}:${z(n.getMinutes())}`;
  };
  // えらんだ写真を、順番に全部送る（1枚失敗しても、ほかは続ける）
  async function sendPhotos(files) {
    const sheet = state.sheet;
    const detail = state.detail;
    const into = sheet ? sheet.photos : detail && detail.pend;
    if (!into || !files.length) return;
    let bad = '';
    state.sending = { n: 0, all: files.length };
    if (sheet) sheet.dirty = true;
    for (const f of files) {
      redraw();
      try {
        into.push({ file: await upload(f), at: nowStamp(), author: author() });
      } catch (err) {
        bad = err.message;
      }
      state.sending.n++;
    }
    state.sending = null;
    redraw();
    if (bad) toast(bad);
  }
  const redraw = () => (state.sheet ? renderSheet() : render());
  const camIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.5 3.5 0 1 0 0 7a3.500 3.500 0 1 0 0-7z"/></svg>';
  // 写真を入れるところ（追加の画面と「くわしく」で同じもの）
  function photoTray(list, main) {
    const s = state.sending;
    return `<div class="st-tray">
      <div class="st-files"><button type="button" class="btn st-file ${main ? '' : 'line'}" data-cam ${s ? 'disabled' : ''}>${camIcon}${list.length ? '続けてとる' : 'カメラでとる'}</button>
        <button type="button" class="btn line st-file" data-pick ${s ? 'disabled' : ''}>写真を何枚もえらぶ</button></div>
      ${s ? `<b role="status">写真を送っています…（${s.n} / ${s.all}）</b>` : ''}
      ${list.length ? `<b>${main ? 'まだ保存していない写真' : '入れる写真'}：${list.length}枚</b><div class="st-grid">${list.map((p, i) => `<div class="np-phw"><img src="${photoUrl(p.file)}" alt=""><button type="button" class="np-x" data-rmphoto="${i}" aria-label="この写真をやめる"><i>×</i></button></div>`).join('')}</div>` : ''}
      ${main && list.length ? `<button type="button" class="btn" data-savephotos ${s ? 'disabled' : ''}>${list.length}枚を保存する</button>` : ''}
    </div>`;
  }
  const miniPhotos = (list) => list.map((p) => `<img src="${photoUrl(p.file)}" alt="" loading="lazy">`).join('');

  // ---------- 部品 ----------
  const personHead = (r) => {
    const u = unitOf(r.unit);
    return `${fruit(u.id, u.color, 28)}<span class="np-name">${esc(r.name)} 様</span><span class="np-room">${esc(u.name)}${r.room ? `・${esc(r.room)}` : ''}${r.left && !r.discharged ? '（退所）' : ''}</span>`;
  };
  const unitFilter = (counts, current) => unitBar([{ id: '', name: '全ユニット' }, ...state.board.units].map((u) => ({ ...u, n: counts[u.id || 'all'] || 0 })), current, 'unit');

  // ---------- チェックリスト ----------
  const tick = '<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></i>';
  const doneBtn = (t) => {
    const arm2 = t.done && armed('undo:' + t.id);
    return `<button type="button" class="np-circle ${t.done ? 'done' : ''} ${arm2 ? 'armed' : ''}" data-done="${esc(t.id)}" aria-pressed="${Boolean(t.done)}" aria-label="${t.done ? 'おわり（2回押すと取り消し）' : 'おわりにする'}">${tick}${arm2 ? 'もう一度<br>で取消' : t.done ? 'おわり' : 'まだ'}</button>`;
  };
  const tags = (t) => `<div class="np-tags"><span class="np-cat c-${esc(t.category)}">${esc(t.category)}</span><span class="np-time">${esc(slotLabel(t))}${t.overdue ? `（${t.slot === 'time' ? '' : esc(t.deadline) + 'を'}すぎています）` : ''}</span><span class="np-rep">${esc(repeatLabel(t))}</span></div>`;
  function taskRow(t) {
    const r = state.board.residents.find((x) => x.unit === t.unit && x.patientId === t.patientId) || { unit: t.unit, name: '' };
    return `<div class="np-task ${t.overdue ? 'late' : ''}">
      ${doneBtn(t)}
      <div class="np-tbody">
        <div class="np-chead">${personHead(r)}</div>
        <div class="np-text">${esc(t.text)}</div>
        ${tags(t)}
        ${t.done ? `<div class="np-status ok">${esc(t.done.at)}　${esc(t.done.author)}</div>` : ''}
        ${t.category === '処置' || t.photoCount ? `<button type="button" class="np-cam" data-camtask="${esc(t.id)}">${miniPhotos(t.photos)}<span>${t.photoCount ? `写真 ${t.photoCount}枚・ふやす` : '写真を入れる'}</span></button>` : ''}
      </div>
      <button type="button" class="btn sub np-edit" data-edittask="${esc(t.id)}">くわしく</button>
    </div>`;
  }

  function checkView() {
    const b = state.board;
    const cats = b.categories.task;
    if (state.checkUnit && !b.units.some((u) => u.id === state.checkUnit)) state.checkUnit = '';
    const allCats = [...cats, ...[...new Set(b.tasks.map((t) => t.category))].filter((c) => !cats.includes(c))];
    if (state.cat && !allCats.includes(state.cat)) state.cat = '';
    const inUnit = b.tasks.filter((t) => !state.checkUnit || t.unit === state.checkUnit);
    const left = (list) => list.filter((t) => !t.done).length;
    const units = unitBar([{ id: '', name: '全ユニット' }, ...b.units].map((u) => ({ ...u, n: left(b.tasks.filter((t) => (!u.id || t.unit === u.id) && (!state.cat || t.category === state.cat))) })), state.checkUnit, 'cunit');
    const catList = ['', ...allCats].map((c) => ({ c, label: c || 'すべて', n: left(inUnit.filter((t) => !c || t.category === c)) }));
    const catsBar = `<div class="np-filter fold cats" role="group" aria-label="分類">${catList.map((x) => `<button type="button" data-cat="${esc(x.c)}" aria-pressed="${state.cat === x.c}">${esc(x.label)}<span class="np-badge n">${x.n}</span></button>`).join('')}</div>
      <select class="np-input st-sel" data-sel-for="cat" aria-label="分類">${catList.map((x) => `<option value="${esc(x.c)}" ${state.cat === x.c ? 'selected' : ''}>${esc(x.c ? x.label : '全種類')}（${x.n}）</option>`).join('')}</select>`;
    const done = inUnit.length - left(inUnit);
    const late = inUnit.filter((t) => t.overdue).length;
    const head = `<div class="np-filters">
      <div class="st-prog"><div><b>今日の作業：${inUnit.length}のうち ${done} おわり</b><span class="${late ? 'late' : ''}">${late ? `時間をすぎたもの ${late}` : '時間をすぎたものはありません'}</span></div>
        <div class="st-track"><i style="width:${inUnit.length ? (done / inUnit.length) * 100 : 0}%"></i></div></div>
      <div class="st-sels">${units}${catsBar}</div></div>
      <div class="st-order"><span>ならべ方</span><div class="st-seg">${[['time', '時間の順'], ['unit', 'ユニットの順']].map(([k, l]) => `<button type="button" data-order="${k}" aria-pressed="${state.order === k}">${l}</button>`).join('')}</div></div>`;

    const tasks = inUnit.filter((t) => !state.cat || t.category === state.cat);
    const at = (t) => t.deadline;
    const todo = tasks.filter((t) => !t.done).sort((x, y) => at(x).localeCompare(at(y)));
    const groups = [];
    if (state.order === 'time') {
      groups.push(['late', '時間をすぎています', todo.filter((t) => t.overdue), 'late']);
      const s = b.config.slots;
      let from = '';
      const order = ['asa', 'hiru', 'yu', 'neru'];
      order.forEach((k, i) => {
        const to = i === order.length - 1 ? '99:99' : s[k].deadline;
        groups.push([k, `これから：${s[k].label}`, todo.filter((t) => !t.overdue && at(t) > from && at(t) <= to), '']);
        from = to;
      });
    } else for (const u of b.units) groups.push(['u-' + u.id, u.name, todo.filter((t) => t.unit === u.id).sort((x, y) => y.overdue - x.overdue || at(x).localeCompare(at(y))), '', u]);
    groups.push(['done', 'おわりました', tasks.filter((t) => t.done), 'fin']);
    const body = groups
      .filter((g) => g[2].length)
      .map(([k, name, list, cls, u]) => {
        const shut = Boolean(state.shut[k]);
        return `<section class="st-group ${cls}"><button type="button" class="st-ghead" data-group="${esc(k)}" aria-expanded="${!shut}"><span>${u ? fruit(u.id, u.color, 28) : ''}${esc(name)}</span><span>${list.length}件　${shut ? '▼ 見る' : '▲ とじる'}</span></button>${shut ? '' : list.map(taskRow).join('')}</section>`;
      })
      .join('');
    return head + (body || `<p class="np-empty">${state.cat || state.checkUnit ? 'この条件の作業はありません' : '作業はありません。「＋ 作業を追加」から入れてください'}</p>`);
  }

  // ---------- メモ ----------
  function memoBox(m) {
    const edited = m.updatedAt ? `（${esc(fmt(m.updatedAt))} ${esc(m.updatedBy)}が直した）` : '';
    return `<div class="np-memo">
      <div class="np-mhead"><span class="np-cat">${esc(m.type)}</span><span class="np-when">${esc(fmt(m.createdAt))}・${esc(m.author)}${edited}</span></div>
      <div class="np-text">${esc(m.text)}</div>
      ${m.photos && m.photos.length ? `<button type="button" class="np-cam" data-open="memo|${esc(m.id)}">${miniPhotos(m.photos.slice(-3))}<span>写真 ${m.photos.length}枚を見る</span></button>` : ''}
      <div class="np-actions"><button type="button" class="btn sub np-edit" data-editmemo="${esc(m.id)}">直す</button></div>
    </div>`;
  }
  // 退所した人：中身は出さず、記録がケアマネジャーに移ったことだけ知らせる
  const gone = (r) => `<div class="np-gone"><b>退所しました${r.dischargedAt ? `（${esc(fmt(r.dischargedAt, false))}）` : ''}</b>この方の記録（看護の記録をふくむ）はケアマネジャーに移りました。見られるのはケアマネジャーだけです。</div>`;
  function memoView() {
    const s = state.memos;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const list = s.residents.filter((r) => !state.memoUnit || r.unit === state.memoUnit);
    const cards = list
      .map((r) => {
        const k = `${r.unit}:${r.patientId}`;
        const all = state.open[k];
        const body = r.discharged
          ? gone(r)
          : all
          ? all.map(memoBox).join('') + `<button type="button" class="btn sub np-morebtn" data-close="${esc(k)}">前のメモをとじる</button>`
          : memoBox(r.latest) + (r.count > 1 ? `<button type="button" class="btn sub np-morebtn" data-more="memo|${esc(k)}">前のメモを見る（${r.count - 1}件）</button>` : '');
        return `<article class="np-card"><div class="np-chead">${personHead(r)}<span class="np-count">${r.count}件</span></div>${body}</article>`;
      })
      .join('');
    return `<div class="np-filters">${unitFilter(s.counts, state.memoUnit)}</div>` + (cards ? `<div class="st-cards">${cards}</div>` : '<p class="np-empty">このユニットのメモはありません</p>');
  }

  // ---------- 履歴 ----------
  const REASON_TEXT = { healed: '治った', stopped: '中止', period: '期間が終わった', discharged: '退所' };
  function periodBox(t) {
    const n = t.photos.length;
    return `<div class="np-period">
      <div class="np-mhead"><span class="np-range">${esc(fmt(t.startDate, false))} 〜 ${esc(fmt(t.endedAt, false))}</span><span class="np-reason ${esc(t.endReason)}">${esc(REASON_TEXT[t.endReason] || t.endReason)}</span><span class="np-cat c-${esc(t.category)}">${esc(t.category)}</span></div>
      <div class="np-text">${esc(t.text)}</div>
      <div class="np-by">終わりにした人：${esc(t.endedBy)}</div>
      ${n ? `<button type="button" class="np-cam" data-open="history|${esc(t.id)}">${miniPhotos(n > 1 ? [t.photos[0], t.photos[n - 1]] : t.photos)}<span>写真 ${n}枚を見る・くらべる</span></button>` : ''}
    </div>`;
  }
  function historyView() {
    const s = state.history;
    if (!s) return '<p class="np-empty">読み込み中…</p>';
    const list = s.residents.filter((r) => !state.histUnit || r.unit === state.histUnit);
    const cards = list
      .map((r) => {
        const k = 'h:' + `${r.unit}:${r.patientId}`;
        const all = state.open[k];
        const body = r.discharged
          ? gone(r)
          : all
          ? all.map(periodBox).join('') + `<button type="button" class="btn sub np-morebtn" data-close="${esc(k)}">前の履歴をとじる</button>`
          : periodBox(r.latest) + (r.count > 1 ? `<button type="button" class="btn sub np-morebtn" data-more="history|${esc(`${r.unit}:${r.patientId}`)}">前の履歴を見る（${r.count - 1}件）</button>` : '');
        return `<article class="np-card"><div class="np-chead">${personHead(r)}<span class="np-count">${r.count}件</span></div>${body}</article>`;
      })
      .join('');
    return `<div class="np-filters">${unitFilter(s.counts, state.histUnit)}</div>` + (cards ? `<div class="st-cards">${cards}</div>` : '<p class="np-empty">このユニットの履歴はありません</p>');
  }

  // ---------- くわしく（1つの作業・メモ・履歴） ----------
  function detailView() {
    const d = state.detail;
    const x = d.item;
    const back = '<button type="button" class="btn sub st-back" data-back>← 一覧にもどる</button>';
    if (!x) return back + '<p class="np-empty">読み込み中…</p>';
    const r = d.person || { unit: x.unit, name: '' };
    const u = unitOf(r.unit);
    const photos = x.photos || [];
    const live = d.kind === 'task';
    const endBtn = (reason, label) => {
      const on = armed(`end:${reason}:${x.id}`);
      return `<button type="button" class="btn ${on ? 'armed' : 'sub'}" data-end="${reason}">${on ? 'もう一度押す' : label}</button>`;
    };
    const armUndo = live && x.done && armed('undo:' + x.id);
    const info = `<section class="np-card st-info">
      <div class="st-who">${fruit(u.id, u.color, 40)}<div><h2>${esc(r.name)} 様</h2><div class="np-room">${esc(u.name)}${r.room ? `・${esc(r.room)}` : ''}</div></div></div>
      <div class="np-text">${esc(x.text)}</div>
      ${live ? tags(x) : d.kind === 'memo'
        ? `<div class="np-mhead np-memo" style="padding:0;border:0;flex-direction:row"><span class="np-cat">${esc(x.type)}</span><span class="np-when">${esc(fmt(x.createdAt))}・${esc(x.author)}</span></div>`
        : `<div class="np-mhead"><span class="np-cat c-${esc(x.category)}">${esc(x.category)}</span><span class="np-reason ${esc(x.endReason)}">${esc(REASON_TEXT[x.endReason] || x.endReason)}</span></div><div class="np-by">${esc(fmt(x.startDate, false))} 〜 ${esc(fmt(x.endedAt, false))}<br>終わりにした人：${esc(x.endedBy)}</div>`}
      ${live ? `<button type="button" class="btn ${armUndo ? 'armed' : x.done ? 'line' : ''}" data-done="${esc(x.id)}">${armUndo ? 'もう一度押すと取り消し' : x.done ? `✓ おわり（${esc(x.done.at)} ${esc(x.done.author)}）` : '今日の分をおわりにする'}</button>
        <button type="button" class="btn sub" data-edit>内容や時間を直す</button>
        <button type="button" class="btn sub" data-addtask="${esc(x.unit)}|${esc(x.patientId)}">＋ この方に作業を追加</button>
        <div class="st-end"><b>この作業を、もうしない</b><div class="np-actions">${endBtn('healed', '治った')}${endBtn('stopped', '中止')}</div><p class="np-note">2回押すと、履歴に移ります。写真も残ります。</p></div>` : ''}
      ${d.kind === 'memo' ? `<button type="button" class="btn sub" data-editmemo="${esc(x.id)}">直す・写真をふやす</button>` : ''}
    </section>`;
    const cmp = d.mode === 'cmp' && photos.length > 1;
    const seg = photos.length > 1 ? `<div class="st-seg">${[['grid', '日ごとに見る'], ['cmp', 'くらべる']].map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${(cmp ? 'cmp' : 'grid') === k}">${l}</button>`).join('')}</div>` : '';
    let list = '';
    if (cmp) {
      const nth = {};
      const opts = photos.map((p) => {
        const day = fmt(p.at, false);
        nth[day] = (nth[day] || 0) + 1;
        return `${day}（${nth[day]}）`;
      });
      const side = (key, label, dflt) => {
        const i = d[key] === null || !photos[d[key]] ? dflt : d[key];
        return `<div><label>${label}<select class="np-input" data-cmp="${key}">${opts.map((o, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label><button type="button" data-big="${i}" aria-label="${esc(opts[i])}を大きく見る"><img src="${photoUrl(photos[i].file)}" alt=""></button></div>`;
      };
      list = `<div class="st-cmp">${side('a', '前', 0)}${side('b', '後', photos.length - 1)}</div>`;
    } else if (photos.length) {
      const days = [...new Set(photos.map((p) => String(p.at).slice(0, 10)))].sort().reverse();
      list = days
        .map((day) => {
          const of = photos.map((p, i) => [p, i]).filter(([p]) => String(p.at).slice(0, 10) === day);
          return `<div><h3 class="st-day">${day === state.board.today ? '今日 ' : ''}${esc(fmt(day, false))}（${of.length}枚）</h3><div class="st-grid">${of.map(([p, i]) => `<button type="button" class="ph" data-big="${i}" aria-label="${esc(fmt(p.at))}の写真を大きく見る"><img src="${photoUrl(p.file)}" alt="" loading="lazy"></button>`).join('')}</div></div>`;
        })
        .join('');
    } else list = '<p class="np-note">まだ写真はありません。</p>';
    return `${back}<div class="st-detail">${info}<section class="np-card st-photos" id="np-photos"><div class="st-phead"><h2>写真 ${photos.length}枚</h2>${seg}</div>${live ? photoTray(d.pend, true) : ''}${list}</section></div>`;
  }
  async function openDetail(kind, id, toPhotos) {
    const item = kind === 'task' ? state.board.tasks.find((x) => x.id === id) : kind === 'memo' ? findMemo(id) : findPeriod(id);
    if (!item) return;
    const from = kind === 'task' ? state.board.residents : (kind === 'memo' ? state.memos : state.history).residents;
    const d = { kind, id, person: from.find((r) => r.unit === item.unit && r.patientId === item.patientId), item: kind === 'task' ? null : item, pend: [], mode: 'grid', a: null, b: null, y: window.scrollY };
    state.detail = d;
    render();
    window.scrollTo(0, 0);
    if (kind === 'task') {
      try {
        d.item = await api(`tasks/${id}`); // 一覧は写真が3枚までなので、全部を読む
      } catch (err) {
        toast(err.message);
        state.detail = null;
      }
      if (state.detail === d || !state.detail) render();
    }
    if (toPhotos && state.detail === d && window.innerWidth <= 760) $('#np-photos').scrollIntoView();
  }
  function closeDetail() {
    const y = state.detail ? state.detail.y : 0;
    state.detail = null;
    render();
    window.scrollTo(0, y);
  }
  async function savePhotos() {
    const d = state.detail;
    let n = 0;
    try {
      const who = needAuthor(savePhotos);
      while (d.pend.length) {
        await api(`tasks/${d.id}/photos`, { method: 'POST', body: { file: d.pend[0].file, author: who } });
        d.pend.shift();
        n++;
      }
      toast(`写真を${n}枚保存しました`);
    } catch (err) {
      if (err.quiet) return;
      toast(n ? `${n}枚は保存しました。${err.message}` : err.message);
    }
    d.item = await api(`tasks/${d.id}`).catch(() => d.item);
    render();
    loadBoard().then(render, () => {});
  }

  // 写真を大きく見る
  function showPhoto(list, i) {
    state.view = { list, i: (i + list.length) % list.length };
    const v = state.view;
    $('#np-viewer img').src = photoUrl(list[v.i].file);
    $('#np-vlabel').textContent = `${fmt(list[v.i].at)}（${v.i + 1} / ${list.length}）`;
    document.querySelectorAll('#np-viewer [data-vstep]').forEach((b) => (b.hidden = list.length < 2));
    $('#np-viewer').hidden = false;
  }

  // ---------- 画面を書く ----------
  function render() {
    $('#np-title').textContent = TABS[state.tab];
    document.title = `${TABS[state.tab]}｜看護師ページ`;
    document.querySelectorAll('.np-tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    // 追加のボタン。履歴は見るだけ、「くわしく」の中には別の追加があるので出さない
    $('#np-add').hidden = state.tab === 'history' || Boolean(state.detail);
    $('#np-add').textContent = state.tab === 'memo' ? '＋ メモを追加' : '＋ 作業を追加';
    // チェックリストのタブに「まだの数」
    const left = state.board ? state.board.tasks.filter((t) => !t.done).length : 0;
    $('#np-tbadge').hidden = !left;
    $('#np-tbadge').textContent = left;
    if (!state.board) {
      $('#np-main').innerHTML = '<p class="np-empty">読み込み中…</p>';
      return;
    }
    $('#np-main').innerHTML = state.detail ? detailView() : state.tab === 'memo' ? memoView() : state.tab === 'history' ? historyView() : checkView();
  }

  // ---------- 読み込み ----------
  async function loadBoard() {
    state.board = await api('board');
  }
  async function loadTab() {
    try {
      if (!state.board) await loadBoard();
      if (state.tab === 'check') await loadBoard();
      if (state.tab === 'memo') state.memos = await api('memos');
      if (state.tab === 'history') state.history = await api('history');
      // 開いている「もっと見る」も新しくする
      for (const k of Object.keys(state.open)) {
        const hist = k.startsWith('h:');
        if (hist !== (state.tab === 'history') || (!hist && state.tab !== 'memo')) continue;
        const [u, p] = (hist ? k.slice(2) : k).split(':');
        state.open[k] = await api(`${hist ? 'history' : 'memos'}/${encodeURIComponent(u)}/${encodeURIComponent(p)}`);
      }
    } catch (err) {
      toast(err.message);
    }
    render();
  }

  // ---------- 入力の画面（下から出る） ----------
  function openSheet(sheet) {
    state.sheet = Object.assign({ error: '', photos: [], newCat: null, dirty: false }, sheet);
    $('#np-back').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet(true);
    $('#np-back').scrollTop = 0;
  }
  function closeSheet() {
    state.sheet = null;
    $('#np-back').hidden = true;
    $('#np-sheet').innerHTML = '';
    document.body.style.overflow = '';
  }
  // まだ入れていないもの（下の帯に出す）
  function missing() {
    const s = state.sheet;
    const m = [];
    if (!s.unit || !s.patientId) m.push('だれの');
    if (!s.category) m.push('種類');
    if (!String(s.text || '').trim()) m.push('内容');
    if (s.kind === 'task') {
      if (!s.slot || (s.slot === 'time' && !s.time)) m.push('いつ');
      if (!s.repeat) m.push('いつまで');
    }
    return m;
  }
  function footHtml() {
    const m = missing();
    return `<div><span class="${m.length ? '' : 'ok'}" role="status">${m.length ? `まだ：${m.join('・')}` : 'ぜんぶ入りました'}</span>
      <button type="button" class="btn sub" data-sclose>やめる</button><button type="button" class="btn" data-ssave ${m.length || state.sending ? 'disabled' : ''}>保存する</button></div>`;
  }
  function sheetHtml() {
    const s = state.sheet;
    const b = state.board;
    const isTask = s.kind === 'task';
    const word = isTask ? '作業' : 'メモ';
    const people = b.residents.filter((r) => r.unit === s.unit);
    const persons = !s.unit
      ? ''
      : people.length
        ? `<div class="st-people">${people.map((r) => `<button type="button" class="np-pick" data-sperson="${esc(r.patientId)}" aria-pressed="${s.patientId === r.patientId}"><span>${esc(r.name)} 様${r.room ? `<small>${esc(r.room)}</small>` : ''}</span></button>`).join('')}</div>`
        : '<p class="np-note">このユニットに利用者がいません</p>';
    const units = `<div class="np-step"><b>1. だれの${word}ですか</b><div class="np-grid">${b.units
      .map((u) => `<button type="button" class="np-pick" data-sunit="${esc(u.id)}" aria-pressed="${s.unit === u.id}">${fruit(u.id, u.color, 26)}${esc(u.name)}</button>`)
      .join('')}</div>${persons}</div>`;
    const catList = isTask ? b.categories.task : b.categories.memo;
    const typed = s.newCat !== null ? s.newCat.trim() : '';
    const norm = (x) => x.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
    const similar = typed ? catList.filter((c) => norm(c).includes(norm(typed)) || norm(typed).includes(norm(c))) : [];
    const cats = `<div class="np-step"><b>2. 種類</b><div class="np-chips">${catList
      .map((c) => `<button type="button" class="np-pick" data-scat="${esc(c)}" aria-pressed="${s.category === c}">${esc(c)}</button>`)
      .join('')}${s.newCat === null ? '<button type="button" class="np-pick np-addcat" data-newcat>＋ 種類をふやす</button>' : ''}</div>
      ${
        s.newCat !== null
          ? `<div class="np-newcat"><input id="np-newcat" maxlength="20" placeholder="新しい種類の名前" value="${esc(s.newCat)}" autocomplete="off"><button type="button" class="btn" data-savecat>ふやす</button><button type="button" class="btn sub" data-cancelcat>やめる</button></div>
            ${similar.length ? `<div class="np-sugg">似た名前があります（押すとえらべます）：<br>${similar.map((c) => `<button type="button" class="np-pick" data-scat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}`
          : ''
      }</div>`;
    const text = `<div class="np-step"><b>3. 内容</b><textarea id="np-text" rows="3" aria-label="内容" maxlength="${isTask ? 2000 : 4000}" placeholder="${isTask ? '例：仙骨部　洗浄 → ゲーベン → ガーゼ' : '例：右腕に内出血（2cm）'}">${esc(s.text || '')}</textarea></div>`;
    let more = '';
    if (isTask) {
      const slots = b.config.slots;
      const slotBtns = [['asa', slots.asa.label], ['hiru', slots.hiru.label], ['yu', slots.yu.label], ['neru', slots.neru.label], ['time', '時間をきめる']];
      more = `<div class="np-step"><b>4. いつしますか</b><div class="np-chips">${slotBtns
        .map(([v, l]) => `<button type="button" class="np-pick" data-sslot="${v}" aria-pressed="${s.slot === v}">${esc(l)}</button>`)
        .join('')}</div>${s.slot === 'time' ? `<input type="time" id="np-time" aria-label="時間" value="${esc(s.time || '')}">` : ''}</div>
        <div class="np-step"><b>5. いつまで続けますか</b><div class="np-chips">${REPEATS.map(([v, l]) => `<button type="button" class="np-pick" data-srepeat="${v}" aria-pressed="${s.repeat === v}">${esc(l)}</button>`).join('')}</div>
        ${s.edit ? `<p class="np-note">はじめた日：${esc(fmt(s.edit.startDate, false))}（この日から数えます）</p>` : ''}</div>`;
    }
    const old = isTask && s.edit && s.edit.photoCount ? `<p class="np-note" style="margin-bottom:8px">これまでの写真 ${s.edit.photoCount}枚は、そのまま残ります。</p>` : '';
    const photos = `<div class="np-step st-pstep"><b>写真（なくても保存できます）</b>${old}${photoTray(s.photos, false)}</div>`;
    const title = isTask ? (s.edit ? '作業を直す' : '作業を追加') : s.edit ? 'メモを直す' : 'メモを追加';
    return `<div class="st-shead"><h2 id="np-sheet-title">${title}</h2><button type="button" class="kt-inline" data-tour-help="">使い方</button></div>
      <div class="st-form">${units}${cats}${text}${more}${photos}</div>
      ${!isTask && s.edit ? '<p class="np-note">メモは消せません。内容を直すことはできます。</p>' : ''}
      ${s.error ? `<p class="np-err" role="alert">${esc(s.error)}</p>` : ''}
      <div class="st-foot" id="np-foot">${footHtml()}</div>`;
  }
  // 入力中の文字を残したまま書きなおす
  function renderSheet(first) {
    const s = state.sheet;
    if (!s) return;
    const sheet = $('#np-sheet');
    const back = $('#np-back');
    const text = $('#np-text');
    if (text && !first) s.text = text.value;
    const time = $('#np-time');
    if (time) s.time = time.value;
    const nc = $('#np-newcat');
    if (nc && s.newCat !== null) s.newCat = nc.value;
    const focus = document.activeElement && document.activeElement.id;
    const caret = focus && document.activeElement.selectionStart;
    const top = back.scrollTop;
    sheet.innerHTML = sheetHtml();
    back.scrollTop = first ? 0 : top;
    if (focus && $('#' + focus)) {
      const el = $('#' + focus);
      el.focus();
      if (typeof caret === 'number' && el.setSelectionRange) el.setSelectionRange(caret, caret);
    }
  }
  function collect() {
    const s = state.sheet;
    if ($('#np-text')) s.text = $('#np-text').value;
    if ($('#np-time')) s.time = $('#np-time').value;
  }
  async function saveSheet() {
    const s = state.sheet;
    collect();
    try {
      const who = needAuthor(saveSheet);
      if (!s.unit || !s.patientId) throw new Error('ユニットと利用者をえらんでください');
      if (!s.category) throw new Error(s.kind === 'task' ? '分類をえらんでください' : 'メモの種類をえらんでください');
      if (!String(s.text || '').trim()) throw new Error('内容を入れてください');
      if (state.sending) throw new Error('写真を送っています。少し待ってください');
      if (s.kind === 'task') {
        if (!s.slot) throw new Error('時間をえらんでください');
        if (s.slot === 'time' && !s.time) throw new Error('時刻を入れてください');
        if (!s.repeat) throw new Error('くり返しをえらんでください');
        const body = { unit: s.unit, patientId: s.patientId, category: s.category, text: s.text, slot: s.slot, time: s.time, repeat: s.repeat, author: who };
        if (s.edit) {
          await api(`tasks/${s.edit.id}`, { method: 'PUT', body });
          for (const p of s.photos) await api(`tasks/${s.edit.id}/photos`, { method: 'POST', body: { file: p.file, author: who } });
        } else {
          await api('tasks', { method: 'POST', body: { ...body, photos: s.photos } });
        }
        toast(s.edit ? '変更を保存しました' : '作業を追加しました');
      } else {
        const body = { unit: s.unit, patientId: s.patientId, type: s.category, text: s.text, photos: s.photos, author: who };
        await api(s.edit ? `memos/${s.edit.id}` : 'memos', { method: s.edit ? 'PUT' : 'POST', body });
        toast(s.edit ? '変更を保存しました' : 'メモを追加しました');
      }
      closeSheet();
      if (state.detail && s.edit && s.kind === 'task') state.detail.item = await api(`tasks/${s.edit.id}`).catch(() => state.detail.item);
      else state.detail = null;
      await loadTab();
    } catch (err) {
      if (err.quiet) return;
      s.error = err.message;
      renderSheet();
      const e = $('.np-err');
      if (e) e.scrollIntoView({ block: 'nearest' });
    }
  }
  async function addCategory() {
    const s = state.sheet;
    const name = ($('#np-newcat') ? $('#np-newcat').value : '').trim();
    if (!name) return toast('名前を入れてください');
    try {
      const who = needAuthor(addCategory);
      const r = await api('categories', { method: 'POST', body: { kind: s.kind, name, author: who } });
      state.board.categories[s.kind] = r.categories;
      clearTimeout(renderSheet.t);
      s.category = r.name;
      s.newCat = null;
      s.dirty = true;
      toast(r.existed ? `「${r.name}」はもうあります。それをえらびました` : `「${r.name}」を追加しました`);
      renderSheet();
    } catch (err) {
      if (!err.quiet) toast(err.message);
    }
  }

  function openTaskForm(task, preset) {
    const t = task || {};
    openSheet({
      kind: 'task',
      edit: task || null,
      unit: t.unit || (preset && preset.unit) || '',
      patientId: t.patientId || (preset && preset.patientId) || '',
      category: t.category || (state.cat && !task ? state.cat : ''),
      text: t.text || '',
      slot: t.slot || '',
      time: t.time || '',
      repeat: t.repeat || '',
      photos: [], // 編集のときは「新しく足す写真」だけ（前の写真はそのまま残る）
    });
  }
  function openMemoForm(memo) {
    const m = memo || {};
    openSheet({ kind: 'memo', edit: memo || null, unit: m.unit || '', patientId: m.patientId || '', category: m.type || '', text: m.text || '', photos: (m.photos || []).slice() });
  }
  const findMemo = (id) => {
    if (!state.memos) return null;
    for (const r of state.memos.residents) if (r.latest && r.latest.id === id) return r.latest;
    for (const list of Object.values(state.open)) for (const m of list) if (m.id === id && m.type !== undefined) return m;
    return null;
  };

  const findPeriod = (id) => {
    if (!state.history) return null;
    for (const r of state.history.residents) if (r.latest && r.latest.id === id) return r.latest;
    for (const [k, list] of Object.entries(state.open)) if (k.startsWith('h:')) for (const t of list) if (t.id === id) return t;
    return null;
  };

  // ---------- 操作 ----------
  async function toggleDone(id, now) {
    const t = state.board.tasks.find((x) => x.id === id);
    if (!t) return;
    const put = (v) => {
      Object.assign(t, v);
      if (state.detail && state.detail.id === id && state.detail.item) Object.assign(state.detail.item, { done: v.done, overdue: v.overdue });
    };
    try {
      const who = needAuthor(() => toggleDone(id, now));
      if (t.done) {
        const key = 'undo:' + id;
        if (!now && !armed(key)) {
          arm(key, 'もう一度押すと「まだ」にもどします');
          return render();
        }
        state.armed = null;
        put(await api(`tasks/${id}/undo`, { method: 'POST', body: { author: who } }));
        toast('「まだ」にもどしました');
      } else {
        put(await api(`tasks/${id}/done`, { method: 'POST', body: { author: who } }));
        const r = state.board.residents.find((x) => x.unit === t.unit && x.patientId === t.patientId);
        toast(`${r ? r.name + ' 様：' : ''}おわりにしました`, id);
      }
      render();
      loadBoard().then(render, () => {});
    } catch (err) {
      if (!err.quiet) {
        toast(err.message);
        loadTab();
      }
    }
  }
  async function endTask(reason) {
    const d = state.detail;
    const key = `end:${reason}:${d.id}`;
    try {
      const who = needAuthor(() => endTask(reason));
      if (!armed(key)) {
        arm(key, 'もう一度押すと、この作業を終わりにします');
        return render();
      }
      state.armed = null;
      await api(`tasks/${d.id}/end`, { method: 'POST', body: { reason, author: who } });
      toast(`「${REASON_TEXT[reason]}」にして、履歴に移しました`);
      state.detail = null;
      await loadTab();
      window.scrollTo(0, d.y);
    } catch (err) {
      if (!err.quiet) toast(err.message);
    }
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button, a');
    if (!el) return;
    const d = el.dataset;
    // 写真を大きく見る画面・小さい窓
    if (el.classList.contains('np-vclose')) return ($('#np-viewer').hidden = true);
    if (d.vstep) return showPhoto(state.view.list, state.view.i + Number(d.vstep));
    if (d.name) return setAuthor(d.name);
    if (d.nameok !== undefined) {
      const v = $('#np-newname').value.trim();
      return v ? setAuthor(v) : $('#np-newname').focus();
    }
    if (d.leave !== undefined) {
      const next = leave.next;
      if (state.sheet) state.sheet.dirty = false;
      else if (state.detail) state.detail.pend = [];
      closePop();
      return next();
    }
    if (d.popclose !== undefined) return closePop();
    if (d.undo) return toggleDone(d.undo, true);
    if (el.id === 'np-author') return askName();
    // 写真を入れる（追加の画面・くわしく）
    if (d.cam !== undefined || d.pick !== undefined) {
      if (state.sheet) collect();
      const f = $(d.cam !== undefined ? '#np-cam' : '#np-file');
      f.value = '';
      return f.click();
    }
    if (d.rmphoto) {
      if (state.sheet) collect();
      (state.sheet ? state.sheet.photos : state.detail.pend).splice(Number(d.rmphoto), 1);
      if (state.sheet) state.sheet.dirty = true;
      return redraw();
    }
    // くわしく
    if (d.back !== undefined) return leave(closeDetail);
    if (d.mode) {
      state.detail.mode = d.mode;
      return render();
    }
    if (d.big) return showPhoto(state.detail.item.photos, Number(d.big));
    if (d.savephotos !== undefined) return savePhotos();
    if (d.edit !== undefined) return leave(() => openTaskForm(state.detail.item));
    if (d.open) {
      const [kind, id] = d.open.split('|');
      return openDetail(kind, id);
    }
    if (d.order) {
      state.order = d.order;
      try {
        localStorage.setItem('kaigo-nurse-order', d.order);
      } catch {}
      return render();
    }
    if (d.group) {
      state.shut[d.group] = !state.shut[d.group];
      return render();
    }
    if (d.tab) {
      return leave(() => {
        state.detail = null;
        state.tab = d.tab;
        try {
          localStorage.setItem('kaigo-nurse-tab', d.tab);
        } catch {}
        window.scrollTo({ top: 0 });
        render();
        return loadTab();
      });
    }
    if (el.id === 'np-add') return state.tab === 'memo' ? openMemoForm() : openTaskForm(null, state.checkUnit ? { unit: state.checkUnit } : null);
    for (const k of ['cunit', 'cat', 'unit']) if (d[k] !== undefined) return setFilter(k, d[k]);
    if (d.done) return toggleDone(d.done);
    if (d.addtask) {
      const [unit, patientId] = d.addtask.split('|');
      return leave(() => openTaskForm(null, { unit, patientId }));
    }
    if (d.edittask) return openDetail('task', d.edittask);
    if (d.editmemo) {
      const m = findMemo(d.editmemo);
      if (m) openMemoForm(m);
      return;
    }
    if (d.camtask) return openDetail('task', d.camtask, true);
    if (d.more) {
      const [kind, k] = d.more.split('|');
      const [u, p] = k.split(':');
      try {
        const list = await api(`${kind === 'history' ? 'history' : 'memos'}/${encodeURIComponent(u)}/${encodeURIComponent(p)}`);
        state.open[kind === 'history' ? 'h:' + k : k] = list;
        render();
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    if (d.close) {
      delete state.open[d.close];
      return render();
    }
    if (d.end) return endTask(d.end);
    // ---- 入力の画面の中 ----
    const s = state.sheet;
    if (!s) return;
    if (d.sclose !== undefined) return leave(closeSheet);
    if (d.ssave !== undefined) return saveSheet();
    if (d.sunit || d.sperson || d.scat || d.sslot || d.srepeat) s.dirty = true;
    if (d.sunit) {
      collect();
      if (s.unit !== d.sunit) s.patientId = '';
      s.unit = d.sunit;
      s.error = '';
      return renderSheet();
    }
    if (d.sperson) {
      collect();
      s.patientId = d.sperson;
      s.error = '';
      return renderSheet();
    }
    if (d.scat) {
      collect();
      s.category = d.scat;
      s.newCat = null;
      s.error = '';
      return renderSheet();
    }
    if (d.newcat !== undefined) {
      collect();
      s.newCat = '';
      renderSheet();
      return $('#np-newcat') && $('#np-newcat').focus();
    }
    if (d.cancelcat !== undefined) {
      collect();
      s.newCat = null;
      return renderSheet();
    }
    if (d.savecat !== undefined) return addCategory();
    if (d.sslot) {
      collect();
      s.slot = d.sslot;
      s.error = '';
      return renderSheet();
    }
    if (d.srepeat) {
      collect();
      s.repeat = d.srepeat;
      s.error = '';
      return renderSheet();
    }
  });

  // しぼりこみ（ボタン・スマホのえらぶ欄）
  function setFilter(k, v) {
    if (k === 'cunit') {
      state.checkUnit = v;
      try {
        localStorage.setItem('kaigo-nurse-unit', v);
      } catch {}
    } else if (k === 'cat') state.cat = v;
    else if (state.tab === 'memo') state.memoUnit = v;
    else state.histUnit = v;
    render();
  }

  document.addEventListener('input', (e) => {
    if (e.target.id === 'np-text' || e.target.id === 'np-time') {
      collect();
      state.sheet.dirty = true;
      $('#np-foot').innerHTML = footHtml();
    }
    if (e.target.id === 'np-newcat') {
      // 似た名前をすぐに出す
      clearTimeout(renderSheet.t);
      renderSheet.t = setTimeout(() => renderSheet(), 250);
    }
  });
  document.addEventListener('change', (e) => {
    const d = e.target.dataset || {};
    if (d.selFor) setFilter(d.selFor, e.target.value);
    if (d.cmp) {
      state.detail[d.cmp] = Number(e.target.value);
      render();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#np-viewer').hidden) $('#np-viewer').hidden = true;
      else if (!$('#np-pop').hidden && !askName.required) closePop();
      else if (state.sheet) leave(closeSheet);
      else if (state.detail) leave(closeDetail);
    }
    if (!$('#np-viewer').hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) showPhoto(state.view.list, state.view.i + (e.key === 'ArrowLeft' ? -1 : 1));
    if (e.key === 'Enter' && e.target.id === 'np-newname' && e.target.value.trim() && !e.isComposing) setAuthor(e.target.value.trim());
    if (e.key === 'Enter' && e.target.id === 'np-newcat' && !e.isComposing) {
      e.preventDefault();
      addCategory();
    }
  });

  // 写真をえらんだとき
  for (const id of ['#np-cam', '#np-file']) $(id).addEventListener('change', (e) => sendPhotos([...e.target.files]));

  // ---------- はじめ ----------
  try {
    const saved = localStorage.getItem('kaigo-nurse-tab');
    if (TABS[saved]) state.tab = saved;
    state.checkUnit = localStorage.getItem('kaigo-nurse-unit') || '';
    if (localStorage.getItem('kaigo-nurse-order') === 'unit') state.order = 'unit';
  } catch {}
  render();
  (async () => {
    try {
      await loadBoard();
    } catch (err) {
      toast(err.message);
    }
    state.author = readAuthor();
    showAuthor();
    await loadTab();
    // 看護師ページを開くたびに（ホームからもどったときも）、記入者をたしかめる
    askName(null, true);
  })();
  // ときどき読みなおす（入力の画面を開いているとき・文字を入れているときはしない）
  setInterval(() => {
    checkAuthorReset();
    const typing = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
    if (state.sheet || state.detail || !$('#np-pop').hidden || typing || document.visibilityState !== 'visible' || state.armed) return;
    loadTab();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkAuthorReset();
      if (!state.sheet && !state.detail) loadTab();
    }
  });
})();
