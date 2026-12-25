'use strict';
// 看護師ページ（看護師アカウントだけ）— チェックリスト・メモ・履歴
// ・画面の文字は日本語だけ（このページは i18n を使わない）
// ・記入者の名前は端末に覚え、nurse.json の時刻（はじめは 7:00 と 20:00）をすぎたら消す
// ・実施済みは1回押すと記録。取り消しは、もう一度ずつ2回押す（まちがい防止）
// ・作業を終える（治癒・中止）ときも2回押す。作業もメモも消さない
(function () {
  const AUTHOR_KEY = 'kaigo-nurse-author-v2';
  const TABS = { check: 'チェックリスト', memo: 'メモ', history: '履歴' };
  const REPEATS = [['daily', '毎日（終了まで）'], ['today', '今日のみ'], ['3d', '3日間'], ['1w', '1週間']];
  const REASONS = { healed: '治癒', stopped: '中止', period: '期間終了', discharged: '退所' };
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
    uploading: 0,
  };

  // ---------- 小さな道具 ----------
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), 2600);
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
  const author = () => $('#np-author').value.trim();
  function showAuthor() {
    const empty = !author();
    $('.np-author').classList.toggle('empty', empty);
    $('#np-need').hidden = !empty;
  }
  // 時刻をすぎたら名前を消す（1分ごとに見る）
  function checkAuthorReset() {
    const name = readAuthor();
    if (name !== author() && document.activeElement !== $('#np-author')) {
      $('#np-author').value = name;
      showAuthor();
      if (!name) renderSheet();
    }
  }
  function needAuthor() {
    if (author()) return author();
    toast('記入者の名前を入れてください');
    if (!state.sheet) {
      window.scrollTo({ top: 0 });
      $('#np-author').focus();
    } else {
      const box = $('#np-sheet-author');
      if (box) box.focus();
    }
    throw Object.assign(new Error('記入者'), { quiet: true });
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
        renderSheet();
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
  // カメラ・写真えらびを開く（どこから開いたかを覚えておく）
  let fileTarget = null;
  function pickPhoto(target) {
    fileTarget = target;
    $('#np-file').value = '';
    $('#np-file').click();
  }
  function photoThumbs(list, opts = {}) {
    return list
      .map((p) => `<button type="button" class="np-ph" data-view="${esc(p.file)}"><img src="${photoUrl(p.file)}" alt="" loading="lazy"><span>${esc(fmt(p.at, false))}</span></button>`)
      .join('');
  }

  // ---------- 部品 ----------
  const unitPill = (unitId) => {
    const u = unitOf(unitId);
    return `<span class="np-unit" style="--c:${esc(u.color)}">${esc(u.name)}</span>`;
  };
  const personHead = (r) => `${unitPill(r.unit)}<span class="np-name">${esc(r.name)} 様</span>${r.room ? `<span class="np-room">${esc(r.room)}</span>` : ''}${r.left ? '<span class="np-left">（退所）</span>' : ''}`;
  function unitFilter(counts, current) {
    const list = [{ id: '', name: '全ユニット', color: '' }, ...state.board.units];
    return `<div class="np-filter" role="group" aria-label="ユニット">${list
      .map(
        (u) =>
          `<button type="button" data-unit="${esc(u.id)}" aria-pressed="${current === u.id}" ${u.color ? `style="--c:${esc(u.color)}"` : ''}>${esc(u.name)}<span class="np-badge n">${counts[u.id || 'all'] || 0}</span></button>`
      )
      .join('')}</div>`;
  }

  // ---------- チェックリスト ----------
  function taskRow(t) {
    const doneKey = 'undo:' + t.id;
    const isArmed = armed(doneKey);
    const circle = t.done
      ? `<button type="button" class="np-circle done ${isArmed ? 'armed' : ''}" data-done="${esc(t.id)}" aria-label="実施済み（2回押すと取り消し）">${isArmed ? 'もう一度で<br>取消' : '✓'}</button>`
      : `<button type="button" class="np-circle" data-done="${esc(t.id)}" aria-label="実施した"></button>`;
    const status = t.done
      ? `<div class="np-status ok">実施済 ${esc(t.done.at)}・${esc(t.done.author)}</div>`
      : t.overdue
        ? `<div class="np-status ng">⚠️ 未実施（${esc(t.deadline)} をすぎています）</div>`
        : `<div class="np-status">未実施（${esc(t.deadline)} まで）</div>`;
    const isCare = t.category === '処置';
    const photos =
      isCare || t.photoCount
        ? `<div class="np-photos">${photoThumbs(t.photos)}${t.photoCount > 3 ? `<span class="np-more-ph">ほか${t.photoCount - 3}枚</span>` : ''}${
            isCare ? `<button type="button" class="np-cam" data-camtask="${esc(t.id)}" aria-label="写真を追加">📷<small>写真</small></button>` : ''
          }</div>`
        : '';
    return `<div class="np-task ${t.overdue ? 'late' : ''}">
      ${circle}
      <div>
        <div class="np-tags"><span class="np-cat c-${esc(t.category)}">${esc(t.category)}</span><span class="np-time">${esc(slotLabel(t))}</span><span class="np-rep">${esc(repeatLabel(t))}</span></div>
        <div class="np-text">${esc(t.text)}</div>
        ${status}
        ${photos}
      </div>
      <button type="button" class="np-edit" data-edittask="${esc(t.id)}" aria-label="編集">✏️</button>
    </div>`;
  }

  function checkView() {
    const b = state.board;
    const cats = b.categories.task;
    if (state.checkUnit && !b.units.some((u) => u.id === state.checkUnit)) state.checkUnit = '';
    const inUnit = b.tasks.filter((t) => !state.checkUnit || t.unit === state.checkUnit);
    // ユニットごと・分類ごとの「まだの数」（まだ 0 で作業があれば ✓）
    const badge = (list) => {
      const n = list.filter((t) => !t.done).length;
      return n ? `<span class="np-badge">${n}</span>` : list.length ? '<span class="np-badge ok">✓</span>' : '';
    };
    const unitsBar = `<p class="np-flabel">ユニット</p><div class="np-filter units" role="group" aria-label="ユニット">${[{ id: '', name: '全ユニット', color: '' }, ...b.units]
      .map(
        (u) =>
          `<button type="button" data-cunit="${esc(u.id)}" aria-pressed="${state.checkUnit === u.id}" ${u.color ? `style="--c:${esc(u.color)}"` : ''}>${esc(u.name)}${badge(b.tasks.filter((t) => !u.id || t.unit === u.id))}</button>`
      )
      .join('')}</div>`;
    const allCats = [...cats, ...[...new Set(b.tasks.map((t) => t.category))].filter((c) => !cats.includes(c))];
    const catsBar = `<p class="np-flabel">分類</p><div class="np-filter" role="group" aria-label="分類">${[['', 'すべて'], ...allCats.map((c) => [c, c])]
      .map(([cat, label]) => `<button type="button" data-cat="${esc(cat)}" aria-pressed="${state.cat === cat}">${esc(label)}${badge(inUnit.filter((t) => !cat || t.category === cat))}</button>`)
      .join('')}</div>`;
    const tasks = inUnit.filter((t) => !state.cat || t.category === state.cat);
    const byPerson = new Map();
    for (const t of tasks) {
      const k = `${t.unit}:${t.patientId}`;
      if (!byPerson.has(k)) byPerson.set(k, []);
      byPerson.get(k).push(t);
    }
    // 並べ方：時間をすぎた未実施 → 未実施 → 実施済み（同じなら締め切りの早い順）
    const rank = (t) => (t.done ? 2 : t.overdue ? 0 : 1);
    const people = b.residents
      .filter((r) => byPerson.has(`${r.unit}:${r.patientId}`))
      .map((r, i) => {
        const list = byPerson.get(`${r.unit}:${r.patientId}`).sort((x, y) => rank(x) - rank(y) || x.deadline.localeCompare(y.deadline));
        return { r, list, i, rank: Math.min(...list.map(rank)) };
      })
      .sort((x, y) => x.rank - y.rank || x.i - y.i);
    const card = ({ r, list, rank: rk }) => `<article class="np-card ${rk === 0 ? 'late' : ''} ${rk === 2 ? 'alldone' : ''}">
        <div class="np-chead">${personHead(r)}<button type="button" class="btn sub np-add" data-addtask="${esc(r.unit)}|${esc(r.patientId)}">＋ 作業を追加</button></div>
        ${list.map(taskRow).join('')}
      </article>`;
    const open = people.filter((p) => p.rank < 2);
    const finished = people.filter((p) => p.rank === 2);
    let cards = open.map(card).join('');
    if (finished.length) cards += `<p class="np-section">✓ 今日の作業が終わった人（${finished.length}人）</p>` + finished.map(card).join('');
    const empty = state.cat || state.checkUnit ? 'この条件の作業はありません' : '作業はありません。上の「＋ 作業を追加」から追加できます';
    return `<div class="np-filters">${unitsBar}${catsBar}</div>` + (cards || `<p class="np-empty">${empty}</p>`);
  }

  // ---------- メモ ----------
  function memoBox(m, latest) {
    const edited = m.updatedAt ? `（${esc(fmt(m.updatedAt))} 編集：${esc(m.updatedBy)}）` : '';
    return `<div class="np-memo">
      <div class="np-mhead">${latest ? '<span class="np-new">最新</span>' : ''}<span class="np-cat">${esc(m.type)}</span><span class="np-when">${esc(fmt(m.createdAt))}</span>
        <button type="button" class="np-edit" data-editmemo="${esc(m.id)}" aria-label="編集">✏️</button></div>
      <div class="np-text">${esc(m.text)}</div>
      ${m.photos && m.photos.length ? `<div class="np-photos">${photoThumbs(m.photos)}</div>` : ''}
      <div class="np-by">記入：${esc(m.author)}${edited}</div>
    </div>`;
  }
  // 退所した人：中身は出さず、記録がケアマネジャーに移ったことだけ知らせる
  const gone = (r) => `<div class="np-gone"><b>🚪 退所しました${r.dischargedAt ? `（${esc(fmt(r.dischargedAt, false))}）` : ''}</b>この方の記録（看護の記録をふくむ）はケアマネジャーに移りました。見られるのはケアマネジャーだけです。</div>`;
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
          ? all.map((m, i) => memoBox(m, i === 0)).join('') + `<button type="button" class="btn sub np-morebtn" data-close="${esc(k)}">閉じる</button>`
          : memoBox(r.latest, true) + (r.count > 1 ? `<button type="button" class="btn sub np-morebtn" data-more="memo|${esc(k)}">もっと見る（${r.count - 1}件）</button>` : '');
        return `<article class="np-card"><div class="np-chead">${personHead(r)}<span class="np-count">${r.count}件</span></div>${body}</article>`;
      })
      .join('');
    return `<div class="np-filters">${unitFilter(s.counts, state.memoUnit)}</div>` + (cards || '<p class="np-empty">このユニットのメモはありません</p>');
  }

  // ---------- 履歴 ----------
  function periodBox(t) {
    return `<div class="np-period">
      <div class="np-mhead"><span class="np-range">${esc(fmt(t.startDate, false))} 〜 ${esc(fmt(t.endedAt, false))}</span><span class="np-reason ${esc(t.endReason)}">${esc(REASONS[t.endReason] || t.endReason)}</span><span class="np-cat c-${esc(t.category)}">${esc(t.category)}</span></div>
      <div class="np-text">${esc(t.text)}</div>
      ${t.photos.length ? `<div class="np-photos">${photoThumbs(t.photos)}</div>` : ''}
      <div class="np-by">終了者：${esc(t.endedBy)}</div>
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
          ? all.map(periodBox).join('') + `<button type="button" class="btn sub np-morebtn" data-close="${esc(k)}">閉じる</button>`
          : periodBox(r.latest) + (r.count > 1 ? `<button type="button" class="btn sub np-morebtn" data-more="history|${esc(`${r.unit}:${r.patientId}`)}">もっと見る（${r.count - 1}件）</button>` : '');
        return `<article class="np-card"><div class="np-chead">${personHead(r)}<span class="np-count">${r.count}件</span></div>${body}</article>`;
      })
      .join('');
    return `<div class="np-filters">${unitFilter(s.counts, state.histUnit)}</div>` + (cards || '<p class="np-empty">このユニットの履歴はありません</p>');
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
    // 追加のボタン（ユニットの「＋ 記録を書く」と同じ場所）。履歴は見るだけなので出さない
    $('#np-add').hidden = state.tab === 'history';
    $('#np-add').textContent = state.tab === 'memo' ? '＋ メモを追加' : '＋ 作業を追加';
    // チェックリストのタブに「まだの数」
    const left = state.board ? state.board.tasks.filter((t) => !t.done).length : 0;
    $('#np-tbadge').hidden = !left;
    $('#np-tbadge').textContent = left;
    if (!state.board) {
      $('#np-main').innerHTML = '<p class="np-empty">読み込み中…</p>';
      return;
    }
    const scrollX = [...document.querySelectorAll('.np-main .np-filter')].map((el) => el.scrollLeft);
    $('#np-main').innerHTML = state.tab === 'memo' ? memoView() : state.tab === 'history' ? historyView() : checkView();
    document.querySelectorAll('.np-main .np-filter').forEach((el, i) => (el.scrollLeft = scrollX[i] || 0));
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
    state.sheet = Object.assign({ error: '', photos: [], newCat: null }, sheet);
    $('#np-back').hidden = false;
    document.body.style.overflow = 'hidden';
    renderSheet(true);
  }
  function closeSheet() {
    state.sheet = null;
    $('#np-back').hidden = true;
    document.body.style.overflow = '';
  }
  function sheetHtml() {
    const s = state.sheet;
    const b = state.board;
    const isTask = s.kind === 'task';
    const units = `<div class="np-step"><b>1. ユニット</b><div class="np-grid">${b.units
      .map((u) => `<button type="button" class="np-pick" style="--c:${esc(u.color)}" data-sunit="${esc(u.id)}" aria-pressed="${s.unit === u.id}">${esc(u.name)}</button>`)
      .join('')}</div></div>`;
    const people = b.residents.filter((r) => r.unit === s.unit);
    const persons = `<div class="np-step"><b>2. 利用者</b>${
      !s.unit
        ? '<p class="np-note">先にユニットをえらんでください</p>'
        : people.length
          ? `<div class="np-grid two">${people
              .map((r) => `<button type="button" class="np-pick" data-sperson="${esc(r.patientId)}" aria-pressed="${s.patientId === r.patientId}">${esc(r.name)} 様${r.room ? `<small>${esc(r.room)}</small>` : ''}</button>`)
              .join('')}</div>`
          : '<p class="np-note">このユニットに利用者がいません</p>'
    }</div>`;
    const catList = isTask ? b.categories.task : b.categories.memo;
    const catName = isTask ? '分類' : 'メモの種類';
    const typed = s.newCat !== null ? s.newCat.trim() : '';
    const norm = (x) => x.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
    const similar = typed ? catList.filter((c) => norm(c).includes(norm(typed)) || norm(typed).includes(norm(c))) : [];
    const cats = `<div class="np-step"><b>3. ${catName}</b><div class="np-chips">${catList
      .map((c) => `<button type="button" class="np-pick" data-scat="${esc(c)}" aria-pressed="${s.category === c}">${esc(c)}</button>`)
      .join('')}${s.newCat === null ? `<button type="button" class="np-pick np-addcat" data-newcat>＋ ${catName}を追加</button>` : ''}</div>
      ${
        s.newCat !== null
          ? `<div class="np-newcat"><input id="np-newcat" maxlength="20" placeholder="新しい${catName}" value="${esc(s.newCat)}" autocomplete="off"><button type="button" class="btn" data-savecat>追加</button><button type="button" class="btn sub" data-cancelcat>やめる</button></div>
            ${similar.length ? `<div class="np-sugg">似た名前があります（押すとえらべます）：<br>${similar.map((c) => `<button type="button" class="np-pick" data-scat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}`
          : ''
      }</div>`;
    const photos = s.photos
      .map((p, i) => `<span class="np-phw"><button type="button" class="np-ph" data-view="${esc(p.file)}"><img src="${photoUrl(p.file)}" alt=""><span>${esc(fmt(p.at, false))}</span></button><button type="button" class="np-x" data-rmphoto="${i}" aria-label="写真をはずす">✕</button></span>`)
      .join('');
    const old = isTask && s.edit && s.edit.photoCount
      ? `<p class="np-note">これまでの写真：${s.edit.photoCount}枚（そのまま残ります）</p><div class="np-photos">${photoThumbs(s.edit.photos)}</div>`
      : '';
    const text = `<div class="np-step"><b>4. ${isTask ? '作業の内容' : 'メモの内容'}</b>
      <div class="np-textrow"><textarea id="np-text" rows="4" maxlength="${isTask ? 2000 : 4000}" placeholder="${isTask ? '例：仙骨部　洗浄 → ゲーベン → ガーゼ' : '例：右腕に内出血（2cm）'}">${esc(s.text || '')}</textarea>
      <button type="button" class="np-cam" data-camsheet aria-label="写真を追加">📷<small>写真</small></button></div>
      ${old}${photos || s.uploading ? `${old ? '<p class="np-note">新しく足す写真：</p>' : ''}<div class="np-photos">${photos}${s.uploading ? '<span class="np-note">写真を送っています…</span>' : ''}</div>` : ''}</div>`;
    let more = '';
    if (isTask) {
      const slots = state.board.config.slots;
      const slotBtns = [['asa', slots.asa.label], ['hiru', slots.hiru.label], ['yu', slots.yu.label], ['time', '時間指定'], ['neru', slots.neru.label]];
      more = `<div class="np-step"><b>5. 時間</b><div class="np-chips">${slotBtns
        .map(([v, l]) => `<button type="button" class="np-pick" data-sslot="${v}" aria-pressed="${s.slot === v}">${esc(l)}</button>`)
        .join('')}</div>${s.slot === 'time' ? `<input type="time" id="np-time" value="${esc(s.time || '')}" style="margin-top:8px">` : ''}</div>
        <div class="np-step"><b>6. くり返し</b><div class="np-chips">${REPEATS.map(([v, l]) => `<button type="button" class="np-pick" data-srepeat="${v}" aria-pressed="${s.repeat === v}">${esc(l)}</button>`).join('')}</div>
        ${s.edit ? `<p class="np-note">はじめた日：${esc(fmt(s.edit.startDate, false))}（くり返しは、この日から数えます）</p>` : ''}</div>`;
    }
    const who = author()
      ? `<div class="np-whoami">記入者：${esc(author())}</div>`
      : `<div class="np-whoami empty">記入者：未入力<input id="np-sheet-author" class="np-input" maxlength="30" placeholder="名前を入れてください" autocomplete="off"></div>`;
    const title = isTask ? (s.edit ? '作業を編集' : '作業を追加') : s.edit ? 'メモを編集' : 'メモを追加';
    let end = '';
    if (isTask && s.edit) {
      const btn = (reason, label) => {
        const k = `end:${reason}:${s.edit.id}`;
        return `<button type="button" class="btn ${armed(k) ? 'armed' : reason}" data-end="${reason}">${armed(k) ? 'もう一度押すと確定' : label}</button>`;
      };
      end = `<div class="np-end"><b>作業を終了して履歴へ移す</b><p>消さずに「履歴」に残ります。まちがい防止のため、2回押します。</p><div class="np-actions">${btn('healed', '治癒で終了')}${btn('stopped', '中止で終了')}</div></div>`;
    }
    return `<div class="np-grab"></div><button type="button" class="kt-inline" data-tour-help="" aria-label="使い方ガイド">❓</button><h2 id="np-sheet-title">${title}</h2>
      ${units}${persons}${cats}${text}${more}${who}
      ${s.error ? `<p class="np-err" role="alert">${esc(s.error)}</p>` : ''}
      <div class="np-actions"><button type="button" class="btn" data-ssave>${s.edit ? '変更を保存' : '保存する'}</button><button type="button" class="btn sub" data-sclose>やめる</button></div>
      ${!isTask && s.edit ? '<p class="np-note">メモは消せません。内容を直すことはできます。</p>' : ''}
      ${end}`;
  }
  // 入力中の文字を残したまま書きなおす
  function renderSheet(first) {
    const s = state.sheet;
    if (!s) return;
    const sheet = $('#np-sheet');
    const text = $('#np-text');
    if (text && !first) s.text = text.value;
    const time = $('#np-time');
    if (time) s.time = time.value;
    const nc = $('#np-newcat');
    if (nc && s.newCat !== null) s.newCat = nc.value;
    const focus = document.activeElement && document.activeElement.id;
    const caret = focus && document.activeElement.selectionStart;
    const top = sheet.scrollTop;
    sheet.innerHTML = sheetHtml();
    sheet.scrollTop = first ? 0 : top;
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
      const who = needAuthor();
      if (!s.unit || !s.patientId) throw new Error('ユニットと利用者をえらんでください');
      if (!s.category) throw new Error(s.kind === 'task' ? '分類をえらんでください' : 'メモの種類をえらんでください');
      if (!String(s.text || '').trim()) throw new Error('内容を入れてください');
      if (s.uploading) throw new Error('写真を送っています。少し待ってください');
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
      const who = needAuthor();
      const r = await api('categories', { method: 'POST', body: { kind: s.kind, name, author: who } });
      state.board.categories[s.kind] = r.categories;
      clearTimeout(renderSheet.t);
      s.category = r.name;
      s.newCat = null;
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

  // ---------- 操作 ----------
  async function toggleDone(id) {
    const t = state.board.tasks.find((x) => x.id === id);
    if (!t) return;
    try {
      const who = needAuthor();
      if (t.done) {
        const key = 'undo:' + id;
        if (!armed(key)) {
          arm(key, 'もう一度押すと「実施済」を取り消します');
          return render();
        }
        state.armed = null;
        Object.assign(t, await api(`tasks/${id}/undo`, { method: 'POST', body: { author: who } }));
        toast('取り消しました');
      } else {
        Object.assign(t, await api(`tasks/${id}/done`, { method: 'POST', body: { author: who } }));
        toast('実施済にしました');
      }
      render();
      loadBoard().then(render, () => {});
    } catch (err) {
      if (!err.quiet) toast(err.message);
      loadTab();
    }
  }
  async function endTask(reason) {
    const s = state.sheet;
    const key = `end:${reason}:${s.edit.id}`;
    try {
      const who = needAuthor();
      if (!armed(key)) {
        arm(key, 'もう一度押すと終了します');
        return renderSheet();
      }
      state.armed = null;
      await api(`tasks/${s.edit.id}/end`, { method: 'POST', body: { reason, author: who } });
      toast(`${REASONS[reason]}で終了しました。履歴に残ります`);
      closeSheet();
      await loadTab();
    } catch (err) {
      if (!err.quiet) {
        s.error = err.message;
        renderSheet();
      }
    }
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button, a');
    if (!el) {
      if (e.target.id === 'np-back') closeSheet();
      if (e.target.closest('#np-viewer')) $('#np-viewer').hidden = true;
      return;
    }
    const d = el.dataset;
    if (el.classList.contains('np-vclose')) return ($('#np-viewer').hidden = true);
    if (d.view) {
      $('#np-viewer img').src = photoUrl(d.view);
      $('#np-viewer').hidden = false;
      return;
    }
    if (d.tab) {
      state.tab = d.tab;
      try {
        localStorage.setItem('kaigo-nurse-tab', d.tab);
      } catch {}
      window.scrollTo({ top: 0 });
      render();
      return loadTab();
    }
    if (el.id === 'np-add') return state.tab === 'memo' ? openMemoForm() : openTaskForm(null, state.checkUnit ? { unit: state.checkUnit } : null);
    if (d.cunit !== undefined) {
      state.checkUnit = d.cunit;
      try {
        localStorage.setItem('kaigo-nurse-unit', d.cunit);
      } catch {}
      return render();
    }
    if (d.cat !== undefined) {
      state.cat = d.cat;
      return render();
    }
    if (d.unit !== undefined) {
      if (state.tab === 'memo') state.memoUnit = d.unit;
      else state.histUnit = d.unit;
      return render();
    }
    if (d.done) return toggleDone(d.done);
    if (d.addtask) {
      const [unit, patientId] = d.addtask.split('|');
      return openTaskForm(null, { unit, patientId });
    }
    if (d.edittask) {
      const t = state.board.tasks.find((x) => x.id === d.edittask);
      if (!t) return;
      openTaskForm(t);
      return;
    }
    if (d.editmemo) {
      const m = findMemo(d.editmemo);
      if (m) openMemoForm(m);
      return;
    }
    if (d.camtask) return pickPhoto({ task: d.camtask });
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
    // ---- 入力の画面の中 ----
    const s = state.sheet;
    if (!s) return;
    if (d.sclose !== undefined) return closeSheet();
    if (d.ssave !== undefined) return saveSheet();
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
    if (d.camsheet !== undefined) {
      collect();
      return pickPhoto({ sheet: true });
    }
    if (d.rmphoto) {
      collect();
      s.photos.splice(Number(d.rmphoto), 1);
      return renderSheet();
    }
    if (d.end) return endTask(d.end);
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'np-author') {
      writeAuthor(e.target.value.trim());
      showAuthor();
    }
    if (e.target.id === 'np-sheet-author') {
      $('#np-author').value = e.target.value;
      writeAuthor(e.target.value.trim());
      showAuthor();
    }
    if (e.target.id === 'np-newcat') {
      // 似た名前をすぐに出す
      clearTimeout(renderSheet.t);
      renderSheet.t = setTimeout(() => renderSheet(), 250);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'np-sheet-author' && e.target.value.trim()) renderSheet();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#np-viewer').hidden) $('#np-viewer').hidden = true;
      else if (state.sheet) closeSheet();
    }
    if (e.key === 'Enter' && e.target.id === 'np-newcat') {
      e.preventDefault();
      addCategory();
    }
  });

  // 写真をえらんだとき
  $('#np-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const target = fileTarget;
    fileTarget = null;
    if (!file || !target) return;
    if (target.task) {
      try {
        const who = needAuthor();
        toast('写真を送っています…');
        const name = await upload(file);
        const t = await api(`tasks/${target.task}/photos`, { method: 'POST', body: { file: name, author: who } });
        const i = state.board.tasks.findIndex((x) => x.id === target.task);
        if (i >= 0) state.board.tasks[i] = t;
        toast('写真を追加しました');
        render();
      } catch (err) {
        if (!err.quiet) toast(err.message);
      }
      return;
    }
    if (target.sheet && state.sheet) {
      const s = state.sheet;
      s.uploading = (s.uploading || 0) + 1;
      renderSheet();
      try {
        const name = await upload(file);
        const now = new Date();
        const z = (n) => String(n).padStart(2, '0');
        s.photos.push({ file: name, at: `${now.getFullYear()}-${z(now.getMonth() + 1)}-${z(now.getDate())} ${z(now.getHours())}:${z(now.getMinutes())}`, author: author() });
      } catch (err) {
        toast(err.message);
      } finally {
        s.uploading--;
        if (state.sheet === s) renderSheet();
      }
    }
  });

  // ---------- はじめ ----------
  try {
    const saved = localStorage.getItem('kaigo-nurse-tab');
    if (TABS[saved]) state.tab = saved;
    state.checkUnit = localStorage.getItem('kaigo-nurse-unit') || '';
  } catch {}
  render();
  (async () => {
    try {
      await loadBoard();
    } catch (err) {
      toast(err.message);
    }
    $('#np-author').value = readAuthor();
    showAuthor();
    await loadTab();
  })();
  // ときどき読みなおす（入力の画面を開いているとき・文字を入れているときはしない）
  setInterval(() => {
    checkAuthorReset();
    const typing = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
    if (state.sheet || typing || document.visibilityState !== 'visible' || state.armed) return;
    loadTab();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkAuthorReset();
      if (!state.sheet) loadTab();
    }
  });
})();
