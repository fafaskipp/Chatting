'use strict';
// 看護のページ：全ユニット（80人）の「今日やること」— 処置（きず・点眼・経管栄養など）と排便の対応
// ・1人の処置は、その人の1枚のカードにまとめる（同じ人に何回足しても、ばらばらにならない）
// ・✅ を押すと実施の記録。よくなった／かわらない／わるくなった と、ひとこと・写真を残せる
// ・治ったら「終える」→ 今日やることから消え、終わった処置（履歴）に残る
// ・文字はスマホのキーボードのマイク（音声入力）でも入れられる
const AUTHOR_KEY = 'kaigo-nurse-author';
const AUTHORS_KEY = 'kaigo-nurse-authors';

const state = {
  me: null,
  view: 'todo', // todo | all | settings | person
  board: null,
  person: null, // 1人の画面のデータ
  personKey: null, // [unit, patientId]
  unit: '', // ユニットでしぼる（空＝全部）
  q: '', // 名前で探す
  showDone: false,
  stoolPick: '', // 「💩 出た」を押して、量をえらんでいる人
  careCtx: null,
  logCtx: null,
  endCtx: null,
  medCtx: null,
  photos: [],
  tplDraft: null, // ひな形の編集中の内容（⚙️ の画面）
  uploading: 0,
};

// ---------- 小さな道具 ----------
const z = (n) => String(n).padStart(2, '0');
const nowTime = () => {
  const d = new Date();
  return `${z(d.getHours())}:${z(d.getMinutes())}`;
};
function dateLabel(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const w = new Date(y, m - 1, d).getDay();
  return t('date.full', { y, m, d, M: I18N.raw('date.months')[m - 1], w: I18N.raw('date.weekdays')[w] });
}
function shortDate(ymd) {
  if (!ymd) return '';
  const [, m, d] = ymd.split('-').map(Number);
  return t('nurse.md', { m, d, M: I18N.raw('date.months')[m - 1] });
}
const pKey = (r) => `${r.unit}:${r.patientId}`;
const today = () => (state.board ? state.board.date : '');
const nApi = (path, opts) => rootApi('nurse/' + path, opts);

function getAuthor() {
  try {
    return localStorage.getItem(AUTHOR_KEY) || '';
  } catch {
    return '';
  }
}
function saveAuthor(name) {
  try {
    localStorage.setItem(AUTHOR_KEY, name);
    const list = JSON.parse(localStorage.getItem(AUTHORS_KEY) || '[]').filter((x) => x !== name);
    list.unshift(name);
    localStorage.setItem(AUTHORS_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {}
}
function authorList() {
  try {
    return JSON.parse(localStorage.getItem(AUTHORS_KEY) || '[]');
  } catch {
    return [];
  }
}
// 保存の前に、記入者の名前があるか
// ダイアログを開いているときは、ダイアログの中の「記入者」（うしろの画面の欄は押せないため）
function author() {
  const dlg = document.querySelector('dialog[open]');
  const input = (dlg && dlg.querySelector('[name=author]')) || $('#author');
  const v = input.value.trim();
  if (!v) {
    toast(t('nurse.needAuthor'));
    input.focus();
    input.classList.add('need');
    throw Object.assign(new Error(t('nurse.needAuthor')), { quiet: true });
  }
  input.classList.remove('need');
  $('#author').value = v;
  saveAuthor(v);
  return v;
}
// ダイアログを開くとき、記入者を入れておく
function fillAuthor(form) {
  form.author.value = $('#author').value.trim() || getAuthor();
  form.author.classList.remove('need');
}

const freqText = (c) => {
  if (c.freq === 'every') return t('nurse.fEvery', { n: c.every });
  if (c.freq === 'weekly') return t('nurse.fWeekly', { days: c.days.map((d) => I18N.raw('date.weekdaysShort')[d]).join('・') });
  if (c.freq === 'prn') return t('nurse.freqPrn');
  return t('nurse.freqDaily');
};
const perDayText = (c) => (c.perDay > 1 ? t('nurse.perDayN', { n: c.perDay }) : '');
const progressIcon = { better: '😊', same: '➖', worse: '⚠️' };
const progressLabel = (p) => (p ? t({ better: 'nurse.pBetter', same: 'nurse.pSame', worse: 'nurse.pWorse' }[p]) : '');
const amountLabel = (a) => (a ? t({ many: 'nurse.aMany', normal: 'nurse.aNormal', few: 'nurse.aFew' }[a]) : '');
const reasonLabel = (r) => t({ healed: 'nurse.rHealed', stopped: 'nurse.rStopped', hospital: 'nurse.rHospital', other: 'nurse.rOther' }[r] || 'nurse.rOther');

function filtered(list) {
  const q = state.q.trim().toLowerCase();
  return list.filter((r) => (!state.unit || r.unit === state.unit) && (!q || r.name.toLowerCase().includes(q) || r.kana.toLowerCase().includes(q) || r.room.toLowerCase().includes(q)));
}

function units() {
  const seen = new Map();
  for (const r of state.board ? state.board.residents : []) if (!seen.has(r.unit)) seen.set(r.unit, { id: r.unit, name: r.unitName, color: r.color });
  return [...seen.values()];
}

// ---------- 部品 ----------
function unitPill(r) {
  return `<span class="n-unit" style="--c:${esc(r.color)}">${esc(r.unitName)}</span>`;
}
function personHead(r, link) {
  const inner = `${unitPill(r)}<span class="n-name">${th('patient.person', { name: r.name })}</span>${r.room ? `<span class="n-room">${esc(r.room)}</span>` : ''}`;
  return link ? `<a class="n-phead" href="#p/${encodeURIComponent(r.unit)}/${encodeURIComponent(r.patientId)}">${inner}<span class="n-go">›</span></a>` : `<div class="n-phead">${inner}</div>`;
}
function filtersHtml() {
  const chips = [{ id: '', name: t('home.allUnits') }, ...units()].map(
    (u) => `<button type="button" class="ufilter ${state.unit === u.id ? 'on' : ''}" data-ufilter="${esc(u.id)}" ${u.color ? `style="--c:${esc(u.color)}"` : ''}>${esc(u.name)}</button>`
  );
  return `<div class="n-filters"><div class="ufilters">${chips.join('')}</div>
    <input type="search" id="q" value="${esc(state.q)}" placeholder="${esc(t('nurse.searchPh'))}" autocomplete="off"></div>`;
}

// 処置の1行（今日やること）
function careRow(r, c) {
  const done = c.done >= c.perDay;
  const count = c.perDay > 1 ? `<span class="n-count">${c.done}/${c.perDay}</span>` : '';
  const last = c.lastProgress ? `<span class="n-prog p-${c.lastProgress}">${progressIcon[c.lastProgress]}</span>` : '';
  return `<div class="n-task ${done ? 'done' : ''}">
    <button type="button" class="n-check" data-log="${esc(c.id)}" data-key="${esc(pKey(r))}" aria-label="${esc(t('nurse.logQuick'))}">${done ? '✅' : '⬜'}</button>
    <div class="n-tbody">
      <div class="n-ttitle">🩹 ${esc(c.title)} ${count} ${last} ${c.reviewDue ? `<span class="n-badge warn">${th('nurse.reviewDue')}</span>` : ''}</div>
      ${c.detail ? `<div class="n-tdetail">${esc(c.detail)}</div>` : ''}
      <div class="n-tmeta">${esc(freqText(c))}${c.perDay > 1 ? '・' + esc(perDayText(c)) : ''}・${th('nurse.dayCount', { n: c.dayCount })}</div>
    </div></div>`;
}

// 排便の行
function bowelRow(r, withAll) {
  const b = r.bowel;
  let head;
  if (b.todayStool) head = `<span class="n-ok">${th('nurse.stoolToday')}</span>`;
  else if (b.days === null) head = `<span class="n-muted">${th('nurse.noStoolRecord')}</span>`;
  else head = `<span class="n-days ${b.days >= 3 ? 'hot' : b.days >= 2 ? 'warm' : ''}">${th('nurse.daysNo', { n: b.days })}</span>`;
  let action = b.action && !b.todayStool ? `<span class="n-action">→ ${esc(b.action.text)}</span>` : '';
  // 便秘時の指示がまだない人：日数だけ数えて、指示を入れるようにうながす
  const noLadder = !b.hasLadder && !b.todayStool && b.days !== null && b.days >= 2;
  if (noLadder) action = `<span class="n-badge warn">${th('nurse.noLadderWarn')}</span>`;
  const medDone = b.today.filter((x) => x.kind === 'med').map((x) => `<span class="n-ok">✅ ${esc(x.text)}${x.time ? ' ' + esc(x.time) : ''}</span>`).join(' ');
  const todo = r.bowelTodo;
  if (!withAll && !todo && !b.todayMed && !b.todayStool) return '';
  const k = pKey(r);
  const pick =
    state.stoolPick === k
      ? `<div class="n-amounts">${['many', 'normal', 'few']
          .map((a) => `<button type="button" class="btn sub" data-stool="${esc(k)}" data-amount="${a}">${esc(amountLabel(a))}</button>`)
          .join('')}<button type="button" class="btn sub" data-stoolcancel>${th('btn.cancel')}</button></div>`
      : '';
  return `<div class="n-task bowel ${todo ? '' : 'done'}">
    <span class="n-check static" aria-hidden="true">${todo ? "⏳" : "✅"}</span>
    <div class="n-tbody">
      <div class="n-ttitle">💩 ${head} ${action}</div>
      ${medDone ? `<div class="n-tdetail">${medDone}</div>` : ''}
      <div class="n-bbtns">
        <button type="button" class="btn sub" data-stoolpick="${esc(k)}">${th('nurse.stoolBtn')}</button>
        <button type="button" class="btn sub" data-med="${esc(k)}">${th('nurse.medBtn')}</button>
        ${noLadder && state.view !== 'person' ? `<a class="btn sub" href="#p/${encodeURIComponent(r.unit)}/${encodeURIComponent(r.patientId)}">${th('nurse.setLadderBtn')}</a>` : ''}
      </div>${pick}
    </div></div>`;
}

// ---------- 画面：今日やること ----------
function todoView() {
  const all = filtered(state.board.residents);
  const withTasks = all.filter((r) => r.dueCount > 0 || r.bowelTodo || r.bowel.action || r.bowel.todayMed);
  const left = withTasks.filter((r) => r.todo > 0);
  const list = state.showDone ? withTasks : left;
  const careLeft = left.reduce((s, r) => s + r.careTodo, 0);
  const bowelLeft = left.filter((r) => r.bowelTodo).length;
  // 終わっていない人が上
  list.sort((a, b) => (b.todo > 0) - (a.todo > 0));
  const cards = list
    .map((r) => {
      const cares = r.cares.filter((c) => c.due && (state.showDone || c.done < c.perDay));
      return `<article class="card n-card ${r.todo ? '' : 'alldone'}">
        ${personHead(r, true)}
        ${r.memo ? `<p class="n-memo">📝 ${esc(r.memo)}</p>` : ''}
        ${cares.map((c) => careRow(r, c)).join('')}
        ${state.showDone || r.bowelTodo ? bowelRow(r, false) : ''}
      </article>`;
    })
    .join('');
  const empty = !list.length ? `<p class="n-empty">${th(withTasks.length ? 'nurse.allDone' : 'nurse.nothingToday')}</p>` : '';
  return `${filtersHtml()}
    <div class="n-summary">
      <div><b>${th('nurse.leftPeople', { n: left.length })}</b>　${th('nurse.leftDetail', { care: careLeft, bowel: bowelLeft })}</div>
      <label class="n-toggle"><input type="checkbox" id="show-done" ${state.showDone ? 'checked' : ''}> ${th('nurse.showDone')}</label>
    </div>${empty}${cards}
    <p class="n-hint">${th('nurse.todoHint')}</p>`;
}

// ---------- 画面：全員 ----------
function allView() {
  const list = filtered(state.board.residents);
  let lastUnit = '';
  const rows = list
    .map((r) => {
      const head = r.unit !== lastUnit ? `<h3 class="n-uhead" style="--c:${esc(r.color)}">${esc(r.unitName)}</h3>` : '';
      lastUnit = r.unit;
      const b = r.bowel;
      const bowel = b.todayStool ? th('nurse.stoolTodayShort') : b.days === null ? '—' : th('nurse.daysShort', { n: b.days });
      return `${head}<a class="n-line" href="#p/${encodeURIComponent(r.unit)}/${encodeURIComponent(r.patientId)}">
        <span class="n-name">${th('patient.person', { name: r.name })}${r.room ? ` <small>${esc(r.room)}</small>` : ''}</span>
        <span class="n-tags">
          ${r.cares.length ? `<span class="n-tag">🩹 ${r.cares.length}</span>` : ''}
          ${r.todo ? `<span class="n-tag warn">${th('nurse.todoN', { n: r.todo })}</span>` : ''}
          <span class="n-tag ${b.days >= 3 && !b.todayStool ? 'hot' : ''}">💩 ${bowel}</span>
          ${r.memo ? '<span class="n-tag">📝</span>' : ''}
        </span><span class="n-go">›</span></a>`;
    })
    .join('');
  return `${filtersHtml()}<div class="card n-list">${rows || `<p class="n-empty">${th('nurse.noPeople')}</p>`}</div>`;
}

// ---------- 画面：1人 ----------
function logLine(l, c, canUndo) {
  return `<li class="n-log ${l.done ? '' : 'nodone'}">
    <div class="n-lmeta">${esc(shortDate(l.date))}${l.time ? ' ' + esc(l.time) : ''}　${l.done ? '✅' : '📝'} ${l.progress ? `<span class="n-prog p-${l.progress}">${esc(progressLabel(l.progress))}</span>` : ''}
      <span class="n-by">${th('note.author', { name: l.author })}</span>
      ${canUndo ? `<button type="button" class="n-x" data-dellog="${esc(c.id)}" data-logid="${esc(l.id)}" aria-label="${esc(t('nurse.undo'))}" title="${esc(t('nurse.undo'))}">✕</button>` : ''}</div>
    ${l.text ? `<div class="n-ltext">${esc(l.text)}</div>` : ''}
    ${l.photos && l.photos.length ? `<div class="n-thumbs">${l.photos.map((f) => `<a href="/api/nurse/uploads/${encodeURIComponent(f)}" target="_blank" rel="noopener"><img src="/api/nurse/uploads/${encodeURIComponent(f)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
  </li>`;
}

function careBlock(r, c, ended) {
  const logs = c.logs.map((l) => logLine(l, c, !ended && l.date === today())).join('');
  const status = ended
    ? `<span class="n-badge">${th('nurse.endedOn', { date: shortDate(c.endDate), reason: reasonLabel(c.endReason) })}</span>`
    : c.due
      ? `<span class="n-badge ${c.done >= c.perDay ? 'ok' : 'warn'}">${c.done >= c.perDay ? th('nurse.doneToday') : th('nurse.notYet', { done: c.done, n: c.perDay })}</span>`
      : `<span class="n-badge">${th('nurse.notToday')}</span>`;
  return `<section class="n-care ${ended ? 'ended' : ''}">
    <div class="n-ctitle">🩹 <b>${esc(c.title)}</b> ${status} ${c.reviewDue ? `<span class="n-badge warn">${th('nurse.reviewDue')}</span>` : ''}</div>
    ${c.detail ? `<div class="n-tdetail">${esc(c.detail)}</div>` : ''}
    <div class="n-tmeta">${esc(freqText(c))}${c.perDay > 1 ? '・' + esc(perDayText(c)) : ''}・${th('nurse.since', { date: shortDate(c.startDate), n: c.dayCount })}${c.reviewDate ? '・' + th('nurse.reviewOn', { date: shortDate(c.reviewDate) }) : ''}・${th('nurse.createdBy', { name: c.createdBy })}</div>
    ${
      ended
        ? `<div class="n-cbtns"><button type="button" class="btn sub" data-reopen="${esc(c.id)}">${th('nurse.reopen')}</button></div>`
        : `<div class="n-cbtns">
            <button type="button" class="btn" data-log="${esc(c.id)}" data-key="${esc(pKey(r))}">${th('nurse.logBtn')}</button>
            <button type="button" class="btn sub" data-editcare="${esc(c.id)}">${th('btn.edit')}</button>
            <button type="button" class="btn sub" data-end="${esc(c.id)}">${th('nurse.endBtn')}</button></div>`
    }
    ${logs ? `<details class="n-logs" ${ended ? '' : 'open'}><summary>${th('nurse.history', { n: c.logs.length })}</summary><ul>${logs}</ul></details>` : `<p class="n-muted">${th('nurse.noLogs')}</p>`}
  </section>`;
}

function personView() {
  const r = state.person;
  if (!r) return `<p class="n-empty">${th('nurse.loading')}</p>`;
  const b = r.bowel;
  const recent = b.recent
    .map(
      (x) => `<li>${esc(shortDate(x.date))}${x.time ? ' ' + esc(x.time) : ''}　${x.kind === 'stool' ? '💩 ' + th('nurse.stool') + (x.amount ? `（${esc(amountLabel(x.amount))}）` : '') : '💊 ' + esc(x.text)}
        <span class="n-by">${th('note.author', { name: x.author })}</span>
        <button type="button" class="n-x" data-delbowel="${esc(x.id)}" aria-label="${esc(t('btn.delete'))}" title="${esc(t('btn.delete'))}">✕</button></li>`
    )
    .join('');
  const ladder = ladderText(b.ladder);
  return `<p><a href="#" class="btn sub" data-back>${th('nurse.back')}</a></p>
    <article class="card n-card">
      ${personHead(r, false)}
      ${r.unitMemo ? `<p class="n-umemo">🏠 ${th('nurse.unitMemo')}：${esc(r.unitMemo)}</p>` : ''}
      <h3>${th('nurse.memoTitle')}</h3>
      <p class="n-hint">${th('nurse.memoHint')}</p>
      <textarea id="memo" rows="4" maxlength="4000" placeholder="${esc(t('nurse.memoPh'))}">${esc(r.memo)}</textarea>
      <div class="form-actions"><button type="button" class="btn" id="memo-save">${th('btn.save')}</button>
        ${r.memoAt ? `<span class="n-muted">${th('nurse.updated', { date: shortDate(r.memoAt.slice(0, 10)), name: r.memoBy })}</span>` : ''}</div>
    </article>

    <article class="card n-card">
      <div class="n-h3row"><h3>${th('nurse.caresTitle')}</h3><button type="button" class="btn" id="add-care">${th('nurse.addCare')}</button></div>
      ${r.cares.length ? r.cares.map((c) => careBlock(r, c, false)).join('') : `<p class="n-muted">${th('nurse.noCares')}</p>`}
    </article>

    <article class="card n-card">
      <h3>${th('nurse.bowelTitle')}</h3>
      ${bowelRow(r, true)}
      ${recent ? `<details class="n-logs"><summary>${th('nurse.bowelHistory')}</summary><ul class="n-blist">${recent}</ul></details>` : ''}
      <details class="n-logs n-ladder" ${b.hasLadder ? '' : 'open'}><summary>${th(b.hasLadder ? 'nurse.ladderSet' : 'nurse.ladderNone')}</summary>
        ${b.hasLadder ? `<ol class="n-steps">${b.ladder.map((st) => `<li>${th('nurse.stepDay', { n: st.day })}　${esc(st.text)}</li>`).join('')}</ol>` : ''}
        <p class="n-hint">${th('nurse.ladderOwnHint')}</p>
        ${
          state.board.templates.length
            ? `<div class="n-chips"><span class="n-muted">${th('nurse.useTemplate')}</span>${state.board.templates.map((tp, i) => `<button type="button" class="chip" data-tpl="${i}">${esc(tp.name)}</button>`).join('')}</div>`
            : ''
        }
        <textarea id="own-ladder" rows="5" placeholder="${esc(t('nurse.ladderPh'))}">${esc(ladder)}</textarea>
        <div class="form-actions"><button type="button" class="btn" id="own-ladder-save">${th('btn.save')}</button></div>
      </details>
    </article>

    ${
      r.ended && r.ended.length
        ? `<article class="card n-card"><details><summary><b>${th('nurse.endedTitle', { n: r.ended.length })}</b></summary>${r.ended.map((c) => careBlock(r, c, true)).join('')}</details></article>`
        : ''
    }`;
}

// ---------- 画面：便秘時の指示（施設の決まり） ----------
const ladderText = (list) => list.map((s) => `${s.day}: ${s.text}`).join('\n');
function settingsView() {
  if (!state.tplDraft) state.tplDraft = state.board.templates.map((tp) => ({ name: tp.name, ladder: ladderText(tp.ladder) }));
  const rows = state.tplDraft
    .map(
      (tp, i) => `<div class="n-tpl">
        <label class="f"><span>${th('nurse.tplName')}</span><input data-tplname="${i}" value="${esc(tp.name)}" maxlength="40"></label>
        <textarea data-tplladder="${i}" rows="5" placeholder="${esc(t('nurse.ladderPh'))}">${esc(tp.ladder)}</textarea>
        <button type="button" class="btn sub" data-tpldel="${i}">${th('nurse.tplDelete')}</button></div>`
    )
    .join('');
  return `<article class="card n-card">
    <h3>${th('nurse.ladderTitle')}</h3>
    <p class="n-hint">${th('nurse.ladderHint')}</p>
    ${rows || `<p class="n-muted">${th('nurse.tplEmpty')}</p>`}
    <div class="form-actions"><button type="button" class="btn sub" id="tpl-add">${th('nurse.tplAdd')}</button>
      <button type="button" class="btn" id="ladder-save">${th('btn.save')}</button></div>
    <p class="n-hint">${th('nurse.ladderWarn')}</p>
  </article>
  <article class="card n-card"><h3>${th('nurse.voiceTitle')}</h3><p class="n-hint">${th('nurse.voiceHint')}</p></article>`;
}

// ---------- 描画 ----------
function render() {
  I18N.applyStatic();
  document.documentElement.lang = I18N.lang;
  document.title = t('nurse.titlePlain') + ' — ' + t('app.name');
  renderLangs(render);
  if (state.me) {
    $('#who').innerHTML = `<span class="me">👤 ${th('home.who', { name: state.me.name })}</span>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sub" href="/">${th('nurse.home')}</a>
      <button type="button" class="btn sub" id="logout">${th('auth.logout')}</button></span>`;
  }
  $('#today-label').textContent = state.board ? dateLabel(state.board.date) + t('date.labelToday') : '';
  $('#author-list').innerHTML = authorList().map((a) => `<option value="${esc(a)}">`).join('');
  document.querySelectorAll('.n-tabs [data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === state.view || (state.view === 'person' && b.dataset.view === 'all'))));
  const main = $('#main');
  if (!state.board) {
    main.innerHTML = `<p class="n-empty">${th('nurse.loading')}</p>`;
    return;
  }
  // 入力中の欄は、書きなおすと消えるので、元にもどす
  const focus = document.activeElement && document.activeElement.id;
  const keep = {};
  for (const id of ['memo', 'own-ladder', 'q']) if ($('#' + id)) keep[id] = [$('#' + id).value, $('#' + id).dataset.dirty];
  main.innerHTML = state.view === 'all' ? allView() : state.view === 'settings' ? settingsView() : state.view === 'person' ? personView() : todoView();
  for (const [id, [v, dirty]] of Object.entries(keep)) {
    const el = $('#' + id);
    if (el && (dirty || id === 'q')) {
      el.value = v;
      if (dirty) el.dataset.dirty = dirty;
    }
  }
  if (focus && $('#' + focus) && ['q', 'memo', 'own-ladder'].includes(focus)) {
    const el = $('#' + focus);
    el.focus();
    if (focus === 'q') el.setSelectionRange(el.value.length, el.value.length);
  }
}

// ---------- 読みこみ ----------
let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  try {
    if (!state.me) {
      state.me = await rootApi('me');
      if (state.me.role === 'unit') {
        location.href = `/u/${encodeURIComponent(state.me.unit)}/`;
        return;
      }
    }
    state.board = await nApi('board');
    if (state.view === 'person' && state.personKey) state.person = await nApi(`resident/${state.personKey.map(encodeURIComponent).join('/')}`);
  } catch (err) {
    if (state.view === 'person') {
      // ユニットで削除された人など
      toast(err.message);
      location.hash = '#all';
    } else toast(err.message);
  } finally {
    loading = false;
  }
  render();
}

// 書いたあとは、一覧と（開いていれば）その人を読みなおす
async function act(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
    await load();
    return true;
  } catch (err) {
    if (!err.quiet) toast(err.message);
    return false;
  }
}

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = /^p\/([^/]+)\/(.+)$/.exec(h);
  state.stoolPick = '';
  if (m) {
    state.view = 'person';
    const k = [m[1], m[2]];
    if (!state.personKey || state.personKey.join(':') !== k.join(':')) state.person = null;
    state.personKey = k;
    window.scrollTo(0, 0);
  } else {
    state.view = ['all', 'settings'].includes(h) ? h : 'todo';
    if (state.view !== 'settings') state.tplDraft = null;
    state.person = null;
    state.personKey = null;
  }
  render();
  load();
}

function findResident(key) {
  if (state.person && pKey(state.person) === key) return state.person;
  return state.board.residents.find((r) => pKey(r) === key);
}
function findCare(id) {
  for (const r of [state.person, ...(state.board ? state.board.residents : [])].filter(Boolean)) {
    const c = [...r.cares, ...(r.ended || [])].find((x) => x.id === id);
    if (c) return { r, c };
  }
  return null;
}

// ---------- ダイアログ ----------
function showError(id, err) {
  const el = $('#' + id);
  el.hidden = !err;
  el.textContent = err ? err.message : '';
}
function openDlg(id) {
  const d = $('#' + id);
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}
function closeDlg(id) {
  const d = $('#' + id);
  if (d.open) d.close ? d.close() : d.removeAttribute('open');
}
const PRESETS = ['褥瘡処置', 'きずの処置', '軟膏塗布', '点眼', '湿布', '経管栄養', 'インスリン注射', '血糖測定', '吸引', '浣腸', '爪の処置', 'バイタル測定'];

function openCare(r, c) {
  state.careCtx = { r, c };
  const f = $('#care-form');
  f.reset();
  $('#care-title').textContent = c ? t('nurse.editCare') : t('nurse.addCare');
  $('#care-who').innerHTML = `${unitPill(r)} ${th('patient.person', { name: r.name })}`;
  $('#care-presets').innerHTML = PRESETS.map((p) => `<button type="button" class="chip" data-preset="${esc(p)}">${esc(p)}</button>`).join('');
  $('#days-wrap').innerHTML = I18N.raw('date.weekdaysShort')
    .map((w, i) => `<label><input type="checkbox" name="days" value="${i}"> ${esc(w)}</label>`)
    .join('');
  f.title.value = c ? c.title : '';
  f.detail.value = c ? c.detail : '';
  f.freq.value = c ? c.freq : 'daily';
  f.every.value = String(c ? c.every : 2);
  f.perDay.value = String(c ? c.perDay : 1);
  f.startDate.value = c ? c.startDate : today();
  f.reviewDate.value = c ? c.reviewDate || '' : '';
  if (c) for (const box of f.querySelectorAll('[name=days]')) box.checked = c.days.includes(Number(box.value));
  $('#care-delete').hidden = !c;
  freqChanged();
  fillAuthor(f);
  showError('care-error');
  openDlg('care-dlg');
}
function freqChanged() {
  const f = $('#care-form');
  $('#every-wrap').hidden = f.freq.value !== 'every';
  $('#days-wrap').hidden = f.freq.value !== 'weekly';
}

function openLog(r, c) {
  state.logCtx = { r, c };
  state.photos = [];
  const f = $('#log-form');
  f.reset();
  $('#log-title').textContent = '🩹 ' + c.title;
  $('#log-who').innerHTML = `${unitPill(r)} ${th('patient.person', { name: r.name })}${c.perDay > 1 ? '　' + th('nurse.countToday', { done: c.done, n: c.perDay }) : ''}`;
  $('#log-detail').textContent = c.detail || '';
  f.date.value = today();
  f.time.value = nowTime();
  renderPhotos();
  fillAuthor(f);
  showError('log-error');
  openDlg('log-dlg');
}
function renderPhotos() {
  $('#log-photos').innerHTML =
    state.photos.map((p, i) => `<span class="n-ph"><img src="/api/nurse/uploads/${encodeURIComponent(p)}" alt=""><button type="button" class="n-x" data-rmphoto="${i}" aria-label="${esc(t('btn.delete'))}">✕</button></span>`).join('') +
    (state.uploading ? `<span class="n-muted">${th('nurse.uploading')}</span>` : '');
}

function openEnd(r, c) {
  state.endCtx = { r, c };
  $('#end-form').reset();
  fillAuthor($('#end-form'));
  $('#end-who').innerHTML = `${unitPill(r)} ${th('patient.person', { name: r.name })}　🩹 ${esc(c.title)}`;
  showError('end-error');
  openDlg('end-dlg');
}

function openMed(r) {
  state.medCtx = { r };
  const f = $('#med-form');
  f.reset();
  $('#med-who').innerHTML = `${unitPill(r)} ${th('patient.person', { name: r.name })}${r.bowel.days !== null ? '　💩 ' + th('nurse.daysNo', { n: r.bowel.days }) : ''}`;
  f.text.value = r.bowel.action ? r.bowel.action.text : '';
  // その人の指示。なければ、ひな形にある対応をえらべるように
  const steps = r.bowel.ladder.length ? r.bowel.ladder : state.board.templates.flatMap((tp) => tp.ladder);
  $('#med-presets').innerHTML = [...new Map(steps.map((s) => [s.text, s])).values()].map((s) => `<button type="button" class="chip" data-medpreset="${esc(s.text)}">${esc(s.text)}</button>`).join('');
  f.date.value = today();
  f.time.value = nowTime();
  fillAuthor(f);
  showError('med-error');
  openDlg('med-dlg');
}

// スマホの写真は大きいので、送る前に小さくする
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
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}
async function uploadPhoto(file) {
  state.uploading++;
  renderPhotos();
  try {
    const small = await shrinkImage(file);
    const res = await fetch('/api/nurse/upload', { method: 'POST', headers: { 'x-filename': encodeURIComponent(small.name || 'photo.jpg') }, body: small });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(errorText(data));
    state.photos.push(data.file);
  } catch (err) {
    toast(err.message || t('err.upload'));
  } finally {
    state.uploading--;
    renderPhotos();
  }
}

// ---------- 操作 ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, a, [data-close]');
  if (!el) return;
  const d = el.dataset;
  if (el.id === 'logout') return logout();
  if (d.close !== undefined) return el.closest('dialog').close();
  if (d.view) {
    location.hash = d.view === 'todo' ? '' : d.view;
    if (d.view === 'todo') route();
    return;
  }
  if (d.back !== undefined) {
    e.preventDefault();
    return history.length > 1 ? history.back() : (location.hash = 'all');
  }
  if (d.ufilter !== undefined) {
    state.unit = d.ufilter;
    return render();
  }
  if (d.preset) {
    $('#care-form').title.value = d.preset;
    return;
  }
  if (d.medpreset) {
    $('#med-form').text.value = d.medpreset;
    return;
  }
  if (d.log) {
    const found = findCare(d.log);
    if (found) openLog(found.r, found.c);
    return;
  }
  if (d.editcare) {
    const found = findCare(d.editcare);
    if (found) openCare(found.r, found.c);
    return;
  }
  if (d.end) {
    const found = findCare(d.end);
    if (found) openEnd(found.r, found.c);
    return;
  }
  if (d.reopen) return act(() => nApi(`cares/${d.reopen}/reopen`, { method: 'POST', body: {} }), t('nurse.reopened'));
  if (d.dellog) {
    if (!confirm(t('nurse.undoConfirm'))) return;
    return act(() => nApi(`cares/${d.dellog}/logs/${d.logid}`, { method: 'DELETE' }), t('nurse.undone'));
  }
  if (d.delbowel) {
    if (!confirm(t('nurse.delConfirm'))) return;
    return act(() => nApi(`bowel/${d.delbowel}`, { method: 'DELETE' }), t('nurse.deleted'));
  }
  if (d.stoolpick) {
    state.stoolPick = state.stoolPick === d.stoolpick ? '' : d.stoolpick;
    return render();
  }
  if (d.stoolcancel !== undefined) {
    state.stoolPick = '';
    return render();
  }
  if (d.stool) {
    const r = findResident(d.stool);
    state.stoolPick = '';
    return act(() => nApi('bowel', { method: 'POST', body: { unit: r.unit, patientId: r.patientId, kind: 'stool', amount: d.amount, date: today(), time: nowTime(), author: author() } }), t('nurse.saved'));
  }
  if (d.med) {
    const r = findResident(d.med);
    if (r) openMed(r);
    return;
  }
  if (d.rmphoto) {
    state.photos.splice(Number(d.rmphoto), 1);
    return renderPhotos();
  }
  if (el.id === 'add-care') return openCare(state.person);
  if (el.id === 'memo-save') {
    const r = state.person;
    return act(async () => {
      await nApi(`people/${encodeURIComponent(r.unit)}/${encodeURIComponent(r.patientId)}`, { method: 'PUT', body: { memo: $('#memo').value, author: author() } });
      delete $('#memo').dataset.dirty;
    }, t('nurse.saved'));
  }
  if (el.id === 'own-ladder-save') {
    const r = state.person;
    return act(async () => {
      await nApi(`people/${encodeURIComponent(r.unit)}/${encodeURIComponent(r.patientId)}`, { method: 'PUT', body: { ladder: $('#own-ladder').value, author: author() } });
      delete $('#own-ladder').dataset.dirty;
    }, t('nurse.saved'));
  }
  if (el.id === 'ladder-save') {
    return act(async () => {
      const r = await nApi('settings', { method: 'PUT', body: { templates: state.tplDraft } });
      state.tplDraft = r.templates.map((tp) => ({ name: tp.name, ladder: ladderText(tp.ladder) }));
    }, t('nurse.saved'));
  }
  if (el.id === 'tpl-add') {
    state.tplDraft.push({ name: '', ladder: '' });
    render();
    const last = document.querySelector(`[data-tplname="${state.tplDraft.length - 1}"]`);
    if (last) last.focus();
    return;
  }
  if (d.tpldel) {
    state.tplDraft.splice(Number(d.tpldel), 1);
    return render();
  }
  if (d.tpl) {
    const tp = state.board.templates[Number(d.tpl)];
    const box = $('#own-ladder');
    box.value = ladderText(tp.ladder);
    box.dataset.dirty = '1';
    return;
  }
  if (el.id === 'care-delete') {
    const { c } = state.careCtx;
    if (!confirm(t('nurse.careDeleteConfirm', { title: c.title }))) return;
    act(() => nApi(`cares/${c.id}`, { method: 'DELETE' }), t('nurse.deleted')).then((ok) => ok && closeDlg('care-dlg'));
  }
});

document.addEventListener('input', (e) => {
  if (['memo', 'own-ladder'].includes(e.target.id)) e.target.dataset.dirty = '1';
  if (e.target.dataset.tplname) state.tplDraft[Number(e.target.dataset.tplname)].name = e.target.value;
  if (e.target.dataset.tplladder) state.tplDraft[Number(e.target.dataset.tplladder)].ladder = e.target.value;
  if (e.target.id === 'q') {
    state.q = e.target.value;
    render();
  }
  if (e.target.id === 'author' || e.target.name === 'author') e.target.classList.remove('need');
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'show-done') {
    state.showDone = e.target.checked;
    render();
  }
  if (e.target.id === 'author' && e.target.value.trim()) saveAuthor(e.target.value.trim());
  if (e.target.name === 'freq') freqChanged();
  if (e.target.id === 'log-file' && e.target.files[0]) {
    uploadPhoto(e.target.files[0]);
    e.target.value = '';
  }
});

$('#care-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const { r, c } = state.careCtx;
  const body = {
    title: f.title.value,
    detail: f.detail.value,
    freq: f.freq.value,
    every: f.every.value,
    days: [...f.querySelectorAll('[name=days]:checked')].map((x) => Number(x.value)),
    perDay: f.perDay.value,
    startDate: f.startDate.value,
    reviewDate: f.reviewDate.value,
    unit: r.unit,
    patientId: r.patientId,
  };
  try {
    body.author = author();
    await nApi(c ? `cares/${c.id}` : 'cares', { method: c ? 'PUT' : 'POST', body });
    closeDlg('care-dlg');
    toast(t('nurse.saved'));
    await load();
  } catch (err) {
    if (!err.quiet) showError('care-error', err);
  }
});

$('#log-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const quick = e.submitter && e.submitter.value === 'quick';
  const { c } = state.logCtx;
  if (state.uploading) return toast(t('nurse.uploading'));
  const body = quick
    ? { date: f.date.value, time: f.time.value }
    : { date: f.date.value, time: f.time.value, progress: (f.querySelector('[name=progress]:checked') || {}).value || '', text: f.text.value, photos: state.photos };
  try {
    body.author = author();
    await nApi(`cares/${c.id}/logs`, { method: 'POST', body });
    closeDlg('log-dlg');
    toast(t('nurse.logged'));
    await load();
  } catch (err) {
    if (!err.quiet) showError('log-error', err);
  }
});

$('#end-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const { c } = state.endCtx;
  try {
    await nApi(`cares/${c.id}/end`, { method: 'POST', body: { reason: f.reason.value, note: f.note.value, date: today(), author: author() } });
    closeDlg('end-dlg');
    toast(t('nurse.ended'));
    await load();
  } catch (err) {
    if (!err.quiet) showError('end-error', err);
  }
});

$('#med-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const { r } = state.medCtx;
  try {
    await nApi('bowel', { method: 'POST', body: { unit: r.unit, patientId: r.patientId, kind: 'med', text: f.text.value, date: f.date.value, time: f.time.value, author: author() } });
    closeDlg('med-dlg');
    toast(t('nurse.saved'));
    await load();
  } catch (err) {
    if (!err.quiet) showError('med-error', err);
  }
});

window.addEventListener('hashchange', route);

// ---------- はじめ ----------
I18N.init();
$('#author').value = getAuthor();
route();
// ほかの看護師の入力を見るため、ときどき読みなおす（ダイアログを開いているときと、入力中はしない）
setInterval(() => {
  const typing = document.activeElement && ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName) && document.activeElement.id !== 'q';
  if (document.querySelector('dialog[open]') || typing || document.visibilityState !== 'visible') return;
  load();
}, 20000);
