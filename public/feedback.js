'use strict';
// ご意見ボックス：アプリへの困りごと・希望・要望を、全ユニットで出し合う
// ・一覧：状態・種類でしぼる、さがす、ならべかえ。👍 / 👎 はその場で押せる（もう一度押すと取り消し）
// ・1つを開くと：中身、投票、状態の進みぐあい、コメントのチャット（だれでも何回でも）
// ・ケアマネジャー：状態を変える（却下は理由が必要）、ルールに合わない投稿・コメントを非表示にする
// ・?embed=1：ケアマネジャーのページの「💬 ご意見」タブの中に出すとき（上のボタンをかくし、日本語で出す）
(function () {
  const EMBED = new URLSearchParams(location.search).get('embed') === '1';
  const KINDS = [
    ['problem', '😣'],
    ['hope', '🙏'],
    ['wish', '💡'],
  ];
  const KIND_IC = Object.fromEntries(KINDS);
  const STEPS = ['new', 'review', 'approved', 'doing', 'done'];
  const STATUSES = [...STEPS, 'rejected'];
  const SEEN_KEY = 'kaigo-fb-seen';

  let me = null;
  let items = [];
  let loaded = false;
  const view = { status: '', kind: '', q: '', sort: 'active' };
  let openId = '';
  let detail = null;
  let pickKind = '';
  let careStatus = '';

  // ---------- 見たかどうか（端末ごと。新しいコメントに ● をつけるため） ----------
  let seen = {};
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {};
  } catch {}
  function markSeen(id) {
    seen[id] = new Date().toISOString();
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch {}
  }
  const isUnread = (i) => !i.mine && (!seen[i.id] ? Date.now() - Date.parse(i.activityAt) < 14 * 86400000 : i.activityAt > seen[i.id]);

  // ---------- 表示の部品 ----------
  function ago(iso) {
    const s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return t('fb.justNow');
    if (s < 3600) return t('fb.minAgo', { n: Math.floor(s / 60) });
    if (s < 86400) return t('fb.hourAgo', { n: Math.floor(s / 3600) });
    const d = new Date(iso);
    const z = (n) => String(n).padStart(2, '0');
    return t('fb.dateTime', { m: d.getMonth() + 1, d: d.getDate(), time: `${z(d.getHours())}:${z(d.getMinutes())}` });
  }
  function fromHtml(f, mine) {
    const name = f.role === 'unit' ? esc(f.name) : f.role === 'nurse' ? th('fb.fromNurse') : th('fb.fromCare');
    const you = mine ? `<span class="fb-you">${th('fb.you')}</span>` : '';
    return `<span class="fb-from" style="--c:${esc(f.color || (f.role === 'care' ? '#6d4c41' : '#1565c0'))}"><i aria-hidden="true"></i>${name}${you}</span>`;
  }
  const kindHtml = (k) => `<span class="fb-kind k-${esc(k)}">${KIND_IC[k] || ''} ${th('fb.k.' + k)}</span>`;
  const stHtml = (s) => `<span class="fb-st st-${esc(s)}">${th('fb.st.' + s)}</span>`;
  function meter(i) {
    const n = i.up + i.down;
    const pct = n ? Math.round((i.up / n) * 100) : 0;
    return `<div class="fb-meter ${n ? '' : 'empty'}" title="${esc(t('fb.meterTitle', { up: i.up, down: i.down }))}"><span style="width:${pct}%"></span></div>`;
  }
  function votesHtml(i, big) {
    const dis = i.hidden ? 'disabled' : '';
    return `<span class="fb-votes ${big ? 'big' : ''}">
      <button type="button" class="fb-v up" data-vote="1" data-id="${esc(i.id)}" aria-pressed="${i.myVote === 1}" ${dis} aria-label="${esc(t('fb.agree'))}">👍 <b>${i.up}</b>${big ? `<small>${th('fb.agree')}</small>` : ''}</button>
      <button type="button" class="fb-v down" data-vote="-1" data-id="${esc(i.id)}" aria-pressed="${i.myVote === -1}" ${dis} aria-label="${esc(t('fb.disagree'))}">👎 <b>${i.down}</b>${big ? `<small>${th('fb.disagree')}</small>` : ''}</button>
    </span>`;
  }

  // ---------- 一覧 ----------
  function shown() {
    const q = view.q.trim().toLowerCase();
    let list = items.filter((i) => (!view.status || i.status === view.status) && (!view.kind || i.kind === view.kind));
    if (q) list = list.filter((i) => (i.title + ' ' + i.body + ' ' + (i.from.name || '')).toLowerCase().includes(q));
    const by = {
      active: (a, b) => (b.activityAt > a.activityAt ? 1 : -1),
      new: (a, b) => (b.createdAt > a.createdAt ? 1 : -1),
      up: (a, b) => b.up - b.down - (a.up - a.down) || b.up - a.up || (b.activityAt > a.activityAt ? 1 : -1),
    }[view.sort];
    return list.sort(by);
  }

  function renderStats() {
    const n = (s) => items.filter((i) => i.status === s).length;
    $('#fb-stats').innerHTML = [['', items.length], ...STATUSES.map((s) => [s, n(s)])]
      .map(
        ([s, c]) => `<button type="button" class="fb-stat st-${s || 'all'}" data-status="${s}" aria-pressed="${view.status === s}">
        <b>${c}</b><span>${s ? th('fb.st.' + s) : th('fb.all')}</span></button>`
      )
      .join('');
    $('#fb-kinds').innerHTML = [['', '🗂'], ...KINDS]
      .map(([k, ic]) => `<button type="button" class="fb-chip" data-kind="${k}" aria-pressed="${view.kind === k}">${ic} ${k ? th('fb.k.' + k) : th('fb.all')}</button>`)
      .join('');
  }

  function cardHtml(i, n) {
    const unread = isUnread(i);
    return `<article class="fb-card k-${esc(i.kind)} ${i.hidden ? 'is-hidden' : ''}" data-open="${esc(i.id)}" tabindex="0" style="--d:${Math.min(n, 12) * 35}ms">
      <div class="fb-card-top">${kindHtml(i.kind)}${stHtml(i.status)}${i.hidden ? `<span class="fb-hid">🙈 ${th('fb.hiddenTag')}</span>` : ''}${unread ? `<span class="fb-dot" title="${esc(t('fb.unread'))}">${th('fb.unread')}</span>` : ''}</div>
      <h3>${esc(i.title)}</h3>
      ${i.body ? `<p class="fb-ex">${esc(i.body)}</p>` : ''}
      ${meter(i)}
      <div class="fb-card-foot">
        <span class="fb-meta">${fromHtml(i.from, i.mine)}<span class="fb-time">${esc(ago(i.createdAt))}</span></span>
        <span class="fb-acts">${votesHtml(i, false)}<button type="button" class="fb-c" data-open="${esc(i.id)}" aria-label="${esc(t('fb.comments'))}">💬 <b>${i.comments}</b></button></span>
      </div>
    </article>`;
  }

  function renderList() {
    renderStats();
    const list = shown();
    if (!loaded) {
      $('#fb-list').innerHTML = `<p class="fb-empty">${th('fb.loading')}</p>`;
      return;
    }
    if (!items.length) {
      $('#fb-list').innerHTML = `<div class="fb-empty big"><div class="fb-empty-ic" aria-hidden="true">📮</div><b>${th('fb.emptyAll')}</b><p>${th('fb.emptyAllSub')}</p>
        <button type="button" class="btn" data-new>${th('fb.writeFirst')}</button></div>`;
      return;
    }
    $('#fb-list').innerHTML = list.length ? list.map(cardHtml).join('') : `<p class="fb-empty">${th('fb.emptyFilter')}</p>`;
  }

  function render() {
    I18N.applyStatic();
    document.title = t('fb.title');
    renderLangs(() => {
      render();
      if (openId && detail) renderDetail();
    });
    renderList();
  }

  async function load() {
    try {
      if (!me) me = await rootApi('me');
      const r = await rootApi('feedback');
      items = r.items;
      loaded = true;
      renderList();
    } catch (e) {
      if (!loaded) $('#fb-list').innerHTML = `<p class="fb-empty">${esc(e.message)}</p>`;
    }
  }

  // ---------- 投票（その場で数を変えて、あとでサーバーの数にそろえる） ----------
  async function doVote(btn) {
    const id = btn.dataset.id;
    const v = Number(btn.dataset.vote);
    const it = items.find((i) => i.id === id) || (detail && detail.id === id ? detail : null);
    if (!it) return;
    const next = it.myVote === v ? 0 : v;
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
    try {
      const d = await rootApi(`feedback/${encodeURIComponent(id)}/vote`, { method: 'PUT', body: { value: next } });
      applyItem(d);
      if (next) toast(next > 0 ? t('fb.votedUp') : t('fb.votedDown'));
    } catch (e) {
      toast(e.message);
    }
  }
  function applyItem(d) {
    const idx = items.findIndex((i) => i.id === d.id);
    const { thread, ...lite } = d;
    if (idx >= 0) items[idx] = { ...items[idx], ...lite };
    else items.unshift(lite);
    if (detail && detail.id === d.id) {
      detail = d;
      renderDetail();
    }
    renderList();
  }

  // ---------- 書く ----------
  function openWrite() {
    pickKind = '';
    $('#fb-title').value = '';
    $('#fb-body').value = '';
    $('#fb-werr').hidden = true;
    renderKindPick();
    counts();
    $('#fb-write').showModal();
  }
  function renderKindPick() {
    $('#fb-kindpick').innerHTML = KINDS.map(
      ([k, ic]) => `<button type="button" class="fb-kp k-${k}" data-pick="${k}" role="radio" aria-checked="${pickKind === k}">
        <span class="ic" aria-hidden="true">${ic}</span><b>${th('fb.k.' + k)}</b><small>${th('fb.kd.' + k)}</small></button>`
    ).join('');
  }
  function counts() {
    document.querySelectorAll('[data-count]').forEach((c) => {
      const el = document.getElementById(c.dataset.count);
      c.textContent = `${el.value.length} / ${el.maxLength}`;
    });
  }
  async function send() {
    const err = $('#fb-werr');
    err.hidden = true;
    const body = { kind: pickKind, title: $('#fb-title').value, body: $('#fb-body').value };
    if (!body.kind) return showErr(t('err.fbKind'));
    if (!body.title.trim()) return showErr(t('err.fbTitle'));
    const b = $('#fb-send');
    b.disabled = true;
    try {
      const d = await rootApi('feedback', { method: 'POST', body });
      $('#fb-write').close();
      markSeen(d.id);
      applyItem(d);
      toast(t('fb.sent'));
      const card = document.querySelector(`.fb-card[data-open="${CSS.escape(d.id)}"]`);
      if (card) {
        card.classList.add('fresh');
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (e) {
      showErr(e.message);
    } finally {
      b.disabled = false;
    }
    function showErr(m) {
      err.textContent = m;
      err.hidden = false;
    }
  }

  // ---------- 1つのご意見 ----------
  async function openDetail(id) {
    openId = id;
    detail = null;
    careStatus = '';
    $('#fb-dbox').innerHTML = `<p class="fb-empty">${th('fb.loading')}</p>`;
    if (!$('#fb-detail').open) $('#fb-detail').showModal();
    await refreshDetail(true);
  }
  async function refreshDetail(scroll) {
    if (!openId) return;
    try {
      const d = await rootApi('feedback/' + encodeURIComponent(openId));
      const box = $('#fb-thread');
      const nearBottom = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      const before = detail ? detail.thread.length : -1;
      // 何も変わっていなければ、書きかけのコメントのじゃまをしないよう描き直さない
      if (!scroll && detail && JSON.stringify(detail) === JSON.stringify(d)) return;
      detail = d;
      markSeen(d.id);
      renderDetail();
      if (scroll || (nearBottom && d.thread.length !== before)) scrollThread();
      const { thread, ...lite } = d;
      const idx = items.findIndex((i) => i.id === d.id);
      if (idx >= 0) items[idx] = { ...items[idx], ...lite };
      renderList();
    } catch (e) {
      $('#fb-dbox').innerHTML = `<p class="fb-empty">${esc(e.message)}</p><div class="form-actions"><button type="button" class="btn sub" data-dclose>${th('fb.close')}</button></div>`;
    }
  }
  function scrollThread() {
    const box = $('#fb-thread');
    if (box) box.scrollTop = box.scrollHeight;
  }

  function stepper(d) {
    if (d.status === 'rejected') {
      return `<div class="fb-rejected"><b>✋ ${th('fb.st.rejected')}</b>${d.statusReason ? `<p>${esc(d.statusReason)}</p>` : ''}</div>`;
    }
    const at = STEPS.indexOf(d.status);
    return `<ol class="fb-steps" aria-label="${esc(t('fb.progress'))}">${STEPS.map(
      (s, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><span class="n">${i < at ? '✓' : i + 1}</span><span class="l">${th('fb.st.' + s)}</span></li>`
    ).join('')}</ol>`;
  }

  function careHtml(d) {
    if (!me || me.role !== 'care') return '';
    const sel = careStatus || d.status;
    return `<details class="fb-care" ${careStatus ? 'open' : ''}>
      <summary>📋 ${th('fb.careTitle')}</summary>
      <div class="fb-care-st" role="radiogroup">${STATUSES.map(
        (s) => `<button type="button" class="fb-st st-${s}" data-cst="${s}" aria-checked="${sel === s}" role="radio">${th('fb.st.' + s)}</button>`
      ).join('')}</div>
      <textarea id="fb-reason" rows="2" maxlength="1000" placeholder="${esc(t(sel === 'rejected' ? 'fb.reasonReq' : 'fb.reasonOpt'))}"></textarea>
      <div class="form-actions">
        <button type="button" class="btn" data-csave>${th('fb.careSave')}</button>
        <button type="button" class="btn sub" data-hide="${d.hidden ? '0' : '1'}">${d.hidden ? th('fb.unhide') : th('fb.hide')}</button>
      </div>
      <p class="fb-carenote">${th('fb.careNote')}</p>
    </details>`;
  }

  function bubble(c) {
    if (c.status) {
      return `<div class="fb-sys st-${esc(c.status)}"><span>${th('fb.statusChanged', { st: t('fb.st.' + c.status) })}</span>${c.text ? `<p>${esc(c.text)}</p>` : ''}<time>${esc(ago(c.at))}</time></div>`;
    }
    const care = me && me.role === 'care';
    const side = c.mine ? 'me' : c.from.role === 'care' ? 'cm' : 'other';
    const body = c.hidden && !care ? `<i class="fb-gone">${th('fb.commentHidden')}</i>` : esc(c.text);
    const tools = care ? `<button type="button" class="fb-chide" data-chide="${esc(c.id)}" data-h="${c.hidden ? '0' : '1'}">${c.hidden ? th('fb.unhide') : '🙈'}</button>` : '';
    return `<div class="fb-msg ${side} ${c.hidden ? 'is-hidden' : ''}">
      <div class="fb-msg-h">${fromHtml(c.from, c.mine)}<time>${esc(ago(c.at))}</time>${tools}</div>
      <div class="fb-bub">${body}</div></div>`;
  }

  function renderDetail() {
    const d = detail;
    if (!d) return;
    const keep = $('#fb-ctext') ? $('#fb-ctext').value : '';
    const reasonKeep = $('#fb-reason') ? $('#fb-reason').value : '';
    const careOpen = document.querySelector('.fb-care') ? document.querySelector('.fb-care').open : false;
    const oldScroll = $('#fb-thread') ? $('#fb-thread').scrollTop : 0;
    const act = document.activeElement;
    const focusId = act && (act.id === 'fb-ctext' || act.id === 'fb-reason') ? act.id : '';
    const caret = focusId ? [act.selectionStart, act.selectionEnd] : null;
    const msgs = d.thread.filter((c) => !c.status).length;
    $('#fb-dbox').innerHTML = `
      <div class="fb-sheet-h fb-dh">
        <button type="button" class="fb-x back" data-dclose aria-label="${esc(t('fb.close'))}">‹</button>
        <span class="fb-dh-tags">${kindHtml(d.kind)}${stHtml(d.status)}${d.hidden ? `<span class="fb-hid">🙈 ${th('fb.hiddenTag')}</span>` : ''}</span>
      </div>
      <div class="fb-dscroll" id="fb-thread">
        <section class="fb-dmain k-${esc(d.kind)}">
          <h2>${esc(d.title)}</h2>
          <p class="fb-dmeta">${fromHtml(d.from, d.mine)}<span class="fb-time">${esc(ago(d.createdAt))}</span></p>
          ${d.body ? `<p class="fb-dbody">${esc(d.body)}</p>` : ''}
          ${d.hidden && d.hiddenReason ? `<p class="fb-hidwhy">🙈 ${esc(d.hiddenReason)}</p>` : ''}
          <div class="fb-dvote">${votesHtml(d, true)}${meter(d)}</div>
          ${stepper(d)}
          ${careHtml(d)}
        </section>
        <h3 class="fb-th-h">💬 ${th('fb.discussion', { n: msgs })}</h3>
        <div class="fb-chat">${d.thread.length ? d.thread.map(bubble).join('') : `<p class="fb-empty small">${th('fb.noComments')}</p>`}</div>
      </div>
      ${
        d.hidden
          ? `<div class="fb-compose off">${th('fb.hiddenNoComment')}</div>`
          : `<form class="fb-compose" id="fb-cform">
        <textarea id="fb-ctext" rows="1" maxlength="1000" placeholder="${esc(t('fb.commentPh'))}" enterkeyhint="send"></textarea>
        <button type="submit" class="btn fb-csend" aria-label="${esc(t('fb.commentSend'))}">➤</button>
      </form>`
      }`;
    const ta = $('#fb-ctext');
    if (ta) {
      ta.value = keep;
      grow(ta);
    }
    const care = document.querySelector('.fb-care');
    if (care && careOpen) care.open = true;
    if ($('#fb-reason')) $('#fb-reason').value = reasonKeep;
    $('#fb-thread').scrollTop = oldScroll;
    if (focusId && $('#' + focusId)) {
      const el = $('#' + focusId);
      el.focus();
      el.setSelectionRange(caret[0], caret[1]);
    }
  }
  function grow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 160) + 'px';
  }

  async function sendComment() {
    const ta = $('#fb-ctext');
    const text = ta.value.trim();
    if (!text) return;
    const btn = document.querySelector('.fb-csend');
    btn.disabled = true;
    try {
      const d = await rootApi(`feedback/${encodeURIComponent(openId)}/comments`, { method: 'POST', body: { text } });
      ta.value = '';
      applyItem(d);
      scrollThread();
      $('#fb-ctext') && $('#fb-ctext').focus();
    } catch (e) {
      toast(e.message);
    } finally {
      if (document.querySelector('.fb-csend')) document.querySelector('.fb-csend').disabled = false;
    }
  }

  async function saveStatus() {
    const status = careStatus || detail.status;
    const reason = $('#fb-reason').value.trim();
    if (status === 'rejected' && !reason) {
      toast(t('err.fbReason'));
      $('#fb-reason').focus();
      return;
    }
    try {
      $('#fb-reason').value = '';
      const d = await rootApi(`feedback/${encodeURIComponent(openId)}/status`, { method: 'PUT', body: { status, reason } });
      careStatus = '';
      applyItem(d);
      toast(t('fb.statusSaved', { st: t('fb.st.' + status) }));
      scrollThread();
    } catch (e) {
      toast(e.message);
    }
  }

  // ---------- 印刷（リーダー会議の資料） ----------
  // ・今しぼりこんで出ている一覧を、そのまま A4 の紙にする（非表示の投稿は入れない）
  // ・1つずつ、中身・賛成と反対の数・状態・話し合い（コメントと状態の知らせ）をのせる
  async function printList() {
    const list = shown().filter((i) => !i.hidden);
    if (!list.length) return toast(t('fb.printNone'));
    const w = window.open('', '_blank');
    if (!w) return toast(t('fb.printBlocked'));
    w.document.write(`<p style="font:16px sans-serif;padding:20px">${esc(t('fb.loading'))}</p>`);
    let details = [];
    try {
      details = await Promise.all(list.map((i) => rootApi('feedback/' + encodeURIComponent(i.id))));
    } catch (e) {
      w.close();
      return toast(e.message);
    }
    const now = new Date();
    const z = (n) => String(n).padStart(2, '0');
    const day = (iso) => {
      const d = new Date(iso);
      return `${d.getFullYear()}/${z(d.getMonth() + 1)}/${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
    };
    const who = (f) => (f.role === 'unit' ? f.name : f.role === 'nurse' ? t('fb.fromNurse') : t('fb.fromCare'));
    const filt = [view.status ? t('fb.st.' + view.status) : '', view.kind ? t('fb.k.' + view.kind) : '', view.q ? `「${view.q}」` : ''].filter(Boolean).join('・') || t('fb.all');
    const counts = STATUSES.map((st) => [st, list.filter((i) => i.status === st).length]).filter(([, n]) => n);
    const item = (d, n) => {
      const thread = d.thread.filter((c) => !c.hidden);
      return `<section class="it">
        <div class="ih"><span class="no">${n}</span><span class="tag">${esc(KIND_IC[d.kind] || '')} ${esc(t('fb.k.' + d.kind))}</span><span class="st">${esc(t('fb.st.' + d.status))}</span><h2>${esc(d.title)}</h2></div>
        <div class="meta">${esc(who(d.from))}　${esc(day(d.createdAt))}　${esc(t('fb.agree'))} <b>${d.up}</b>　${esc(t('fb.disagree'))} <b>${d.down}</b>　${esc(t('fb.comments'))} <b>${d.comments}</b></div>
        ${d.body ? `<p class="body">${esc(d.body)}</p>` : ''}
        ${d.status === 'rejected' && d.statusReason ? `<p class="why">${esc(t('fb.st.rejected'))}：${esc(d.statusReason)}</p>` : ''}
        ${thread.length ? `<ul class="th">${thread.map((c) => `<li${c.status ? ' class="sys"' : ''}><span>${esc(c.status ? t('fb.statusChanged', { st: t('fb.st.' + c.status) }) : who(c.from))}　${esc(day(c.at))}</span>${c.text ? `<div>${esc(c.text)}</div>` : ''}</li>`).join('')}</ul>` : ''}
        <div class="memo">${esc(t('fb.printMemo'))}</div>
      </section>`;
    };
    const html = `<!doctype html><html lang="${esc(document.documentElement.lang || 'ja')}"><head><meta charset="utf-8"><title>${esc(t('fb.printTitle'))}</title>
<style>
@font-face { font-family: "BIZ UDPGothic Kaigo"; font-weight: 400; src: url(/fonts/biz-udpgothic-jp-400.woff2) format("woff2"); }
@font-face { font-family: "BIZ UDPGothic Kaigo"; font-weight: 700; src: url(/fonts/biz-udpgothic-jp-700.woff2) format("woff2"); }
@page { size: A4; margin: 14mm 12mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #1b2430; font: 11pt/1.55 "BIZ UDPGothic Kaigo", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", sans-serif; background: #eef1f5; }
.bar { position: sticky; top: 0; display: flex; gap: 8px; justify-content: flex-end; padding: 10px 16px; background: #fff; border-bottom: 1px solid #d8dee6; }
.bar button { font: inherit; font-weight: 700; padding: 8px 18px; border-radius: 10px; border: 1px solid #c4ccd7; background: #fff; cursor: pointer; }
.bar button.go { background: #0e6655; border-color: #0e6655; color: #fff; }
.paper { max-width: 186mm; margin: 16px auto; background: #fff; padding: 12mm; }
h1 { margin: 0; font-size: 18pt; }
.sub { color: #556070; margin: 2px 0 8px; }
.sum { display: flex; flex-wrap: wrap; gap: 6px 14px; padding: 6px 0 10px; border-bottom: 2px solid #1b2430; margin-bottom: 8px; }
.it { break-inside: avoid; padding: 8px 0 10px; border-bottom: 1px solid #d8dee6; }
.ih { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.ih h2 { margin: 0; font-size: 13pt; flex: 1 1 60%; }
.no { font-weight: 700; color: #1f5fd1; }
.tag, .st { font-size: 9.5pt; font-weight: 700; padding: 0 8px; border: 1px solid #c4ccd7; border-radius: 6px; }
.st { background: #f4f6f9; }
.meta { color: #556070; font-size: 9.5pt; margin-top: 2px; }
.body { margin: 4px 0 0; white-space: pre-wrap; }
.why { margin: 4px 0 0; color: #b3261e; font-weight: 700; }
.th { list-style: none; margin: 6px 0 0; padding: 0 0 0 12px; border-left: 3px solid #d8dee6; font-size: 10pt; }
.th li { margin: 3px 0; }
.th li span { color: #556070; font-size: 9pt; }
.th li.sys span { color: #0e6655; font-weight: 700; }
.th li div { white-space: pre-wrap; }
.memo { margin-top: 6px; height: 13mm; border: 1px dashed #b5beca; border-radius: 6px; padding: 2px 8px; color: #8a94a3; font-size: 9pt; }
@media print { body { background: #fff; } .bar { display: none; } .paper { margin: 0; padding: 0; max-width: none; } }
</style></head><body>
<div class="bar"><button type="button" class="go" onclick="window.print()">${esc(t('fb.printDo'))}</button><button type="button" onclick="window.close()">${esc(t('fb.close'))}</button></div>
<div class="paper">
<h1>${esc(t('fb.printTitle'))}</h1>
<p class="sub">${esc(t('fb.printSub', { date: day(now.toISOString()), filter: filt, n: list.length }))}</p>
<div class="sum">${counts.map(([st, n]) => `<span>${esc(t('fb.st.' + st))} <b>${n}</b></span>`).join('')}</div>
${details.map((d, i) => item(d, i + 1)).join('')}
</div></body></html>`;
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  // ---------- 押したときの動き ----------
  document.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-vote]');
    if (v) {
      e.stopPropagation();
      return doVote(v);
    }
    if (e.target.closest('#fb-print')) return printList();
    if (e.target.closest('[data-new]') || e.target.closest('#fb-new')) return openWrite();
    const st = e.target.closest('[data-status]');
    if (st) {
      view.status = view.status === st.dataset.status ? '' : st.dataset.status;
      return renderList();
    }
    const k = e.target.closest('[data-kind]');
    if (k) {
      view.kind = k.dataset.kind;
      return renderList();
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      pickKind = pick.dataset.pick;
      renderKindPick();
      return $('#fb-title').focus();
    }
    if (e.target.closest('[data-close]')) return $('#fb-write').close();
    if (e.target.closest('#fb-send')) return send();
    if (e.target.closest('[data-dclose]')) return $('#fb-detail').close();
    const cst = e.target.closest('[data-cst]');
    if (cst) {
      careStatus = cst.dataset.cst;
      document.querySelectorAll('[data-cst]').forEach((b) => b.setAttribute('aria-checked', b === cst));
      $('#fb-reason').placeholder = t(careStatus === 'rejected' ? 'fb.reasonReq' : 'fb.reasonOpt');
      return;
    }
    if (e.target.closest('[data-csave]')) return saveStatus();
    const h = e.target.closest('[data-hide]');
    if (h) {
      const hide = h.dataset.hide === '1';
      let reason = '';
      if (hide) {
        reason = prompt(t('fb.hideAsk'), '');
        if (reason === null) return;
      }
      try {
        applyItem(await rootApi(`feedback/${encodeURIComponent(openId)}/hide`, { method: 'PUT', body: { hidden: hide, reason } }));
        toast(hide ? t('fb.hiddenDone') : t('fb.unhiddenDone'));
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    const ch = e.target.closest('[data-chide]');
    if (ch) {
      const hide = ch.dataset.h === '1';
      if (hide && !confirm(t('fb.hideCommentAsk'))) return;
      try {
        applyItem(await rootApi(`feedback/${encodeURIComponent(openId)}/comments/${encodeURIComponent(ch.dataset.chide)}`, { method: 'PUT', body: { hidden: hide } }));
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    const o = e.target.closest('[data-open]');
    if (o) return openDetail(o.dataset.open);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches && e.target.matches('.fb-card')) openDetail(e.target.dataset.open);
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.id === 'fb-ctext') {
      e.preventDefault();
      sendComment();
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (e.target.id === 'fb-body' || e.target.id === 'fb-title')) send();
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'fb-cform') {
      e.preventDefault();
      sendComment();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'fb-title' || e.target.id === 'fb-body') counts();
    if (e.target.id === 'fb-ctext') grow(e.target);
    if (e.target.id === 'fb-q') {
      view.q = e.target.value;
      renderList();
    }
  });
  $('#fb-sort').addEventListener('change', (e) => {
    view.sort = e.target.value;
    renderList();
  });
  $('#fb-detail').addEventListener('close', () => {
    openId = '';
    detail = null;
  });
  // 外側（暗いところ）を押したら閉じる
  for (const id of ['#fb-write', '#fb-detail']) {
    $(id).addEventListener('click', (e) => {
      if (e.target === $(id)) $(id).close();
    });
  }

  I18N.init();
  if (EMBED) {
    document.body.classList.add('embed');
    I18N.setLang('ja', { persist: false });
  }
  render();
  load();
  // ほかのユニットの投票・コメントも、だいたい10秒で出る
  setInterval(() => {
    if (document.hidden) return;
    if (openId) refreshDetail(false);
    else if (!$('#fb-write').open) load();
  }, 10000);
})();
