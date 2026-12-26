'use strict';
// ホーム（ユニットえらび）：8つのユニットのボタン。記録はユニットごとに別々に保存される。
// ・ユニットのアカウント：自分のユニットは書ける。ほかのユニットは見るだけ
// ・看護師・ケアマネジャー：アカウントの設定ボタンと、今日の大事なこと（全ユニット）が出る
let units = [];
let me = null;
let week = { days: [], items: [] };
let unitFilter = ''; // 「この1週間」を1つのユニットだけにしぼる（空＝全ユニット）

const trText = (n) => (I18N.lang !== 'ja' && n.tr && n.tr[I18N.lang] && n.tr[I18N.lang].text) || n.text;

// 日付の見出し（例：11月15日（日）　今日）
function dayLabel(ymd, i) {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = new Date(y, m - 1, d).getDay();
  const full = t('date.full', { y, m, d, M: I18N.raw('date.months')[m - 1], w: I18N.raw('date.weekdays')[w] });
  return full + (i === 0 ? t('date.labelToday') : i === 1 ? t('date.labelYesterday') : '');
}

function weekHtml() {
  const items = unitFilter ? week.items.filter((n) => n.unit === unitFilter) : week.items;
  const hiyari = items.filter((n) => n.incidentKind === 'hiyari').length;
  const jiko = items.filter((n) => n.incidentKind === 'jiko').length;
  const chips = [{ id: '', name: t('home.allUnits') }, ...units].map(
    (u) => `<button type="button" class="ufilter ${unitFilter === u.id ? 'on' : ''}" data-ufilter="${esc(u.id)}" style="${u.color ? `--c:${esc(u.color)}` : ''}">${esc(u.name)}</button>`
  );
  const days = week.days
    .map((day, i) => {
      const list = items.filter((n) => n.date === day);
      return `<section class="day">
        <h3 class="day-h">${esc(dayLabel(day, i))}<span class="day-n">${list.length ? esc(t('bars.count', { n: list.length })) : ''}</span></h3>
        ${
          list.length
            ? list
                .map(
                  (n) => `<a class="today-item ${n.incident ? 'inc' : ''}" href="u/${encodeURIComponent(n.unit)}/" style="--c:${esc(n.color)}">
                  <span class="u">${esc(n.unitName)}</span>
                  <span class="meta">${n.time ? '🕒 ' + esc(n.time) + '　' : ''}${n.incidentKind === 'jiko' ? '🚨 ' : n.incident ? '⚠️ ' : ''}${n.important ? '⭐ ' : ''}${esc(I18N.catLabel(n.category))}${n.patient ? '　👤 ' + th('patient.person', { name: n.patient }) : ''}</span>
                  <span class="txt">${esc(trText(n))}${n.author ? `<small>${th('note.author', { name: n.author })}</small>` : ''}</span></a>`
                )
                .join('')
            : `<p class="day-none">${th('home.dayNone')}</p>`
        }
      </section>`;
    })
    .join('');
  return `<div class="card week"><h2>${th('home.weekTitle')}</h2>
    <p class="lead">${th('home.weekLead', { n: items.length, hiyari, jiko })}</p>
    <div class="ufilters">${chips.join('')}</div>${days}</div>`;
}

let careUnread = 0; // ケアマネジャー：まだ開いていない報告の数
let fbNew = 0; // ご意見ボックス：まだ「受付」のままのご意見の数

function render() {
  I18N.applyStatic();
  document.documentElement.lang = I18N.lang;
  document.title = t('app.name');
  renderLangs(render);
  if (!me) return;
  const staff = me.role !== 'unit';
  $('#who').innerHTML = `<span class="me">👤 ${th('home.who', { name: me.name })}</span>
    <span style="display:flex;gap:8px;flex-wrap:wrap">
      ${staff ? `<a class="btn sub" href="account.html">${th('acct.button')}</a>` : ''}
      <button type="button" class="btn sub" id="logout">${th('auth.logout')}</button>
    </span>`;
  $('#warn').innerHTML = me.mustChange
    ? `<div class="warn">${th('auth.mustChange')} <a href="${staff ? 'account.html' : `u/${encodeURIComponent(me.unit)}/#account`}">${th('auth.changeLink')}</a></div>`
    : '';
  $('#msg').hidden = units.length > 0;
  if (!units.length) $('#msg').textContent = t('launcher.loadFail');
  $('#units').innerHTML = units
    .map((u) => {
      const own = me.unit === u.id;
      // ユニットのアカウント：開けるのは自分のユニットと夜勤のペアだけ。ほかは🔒（押せない）
      if (!staff && u.allowed === false) {
        return `<span class="unit locked" style="--c:${esc(u.color)}" aria-disabled="true">
        ${fruitSvg(u)}<span class="name">${esc(u.name)}</span><span class="role">🔒 ${th('home.locked')}</span></span>`;
      }
      const role = staff ? '' : `<span class="role">${own ? th('home.own') : '🌙 ' + th('home.pair')}</span>`;
      return `<a class="unit ${own ? 'own' : ''}" style="--c:${esc(u.color)}" href="u/${encodeURIComponent(u.id)}/">
        ${fruitSvg(u)}<span class="name">${esc(u.name)}</span>${role}
        <span class="stat">${u.today ? esc(t('launcher.today', { n: u.today })) : ''}${u.important ? `<span class="badge">⭐ ${u.important}</span>` : ''}</span></a>`;
    })
    .join('') +
    // いちばん最後に「📖 マニュアル」のタイル（ユニットと同じ形。押すと別のタブで開く）
    `<a class="unit manual-tile" href="/manual" target="_blank" rel="noopener">
        <span class="manual-ic" aria-hidden="true">📖</span><span class="name">${th('btn.manualShort')}</span><span class="role">${th('home.manualSub')}</span></a>` +
    // そのとなりに「💬 ご意見ボックス」（アプリへの困りごと・希望・要望を全ユニットで出し合う）
    `<a class="unit fb-tile" href="/feedback.html">
        <span class="manual-ic" aria-hidden="true">💬</span><span class="name">${th('home.fbName')}</span><span class="role">${th('home.fbSub')}</span>
        <span class="stat">${fbNew ? `<span class="badge fb-badge">${th('home.fbNew', { n: fbNew })}</span>` : ''}</span></a>`;
  // 看護のページ（全ユニットの処置・排便）への入り口
  $('#nurse-link').innerHTML = me.role === 'nurse'
    ? `<a class="nurse-go" href="nurse.html"><span class="emoji" aria-hidden="true">🩺</span><span><b>${th('nurse.titlePlain')}</b><small>${th('nurse.homeLead')}</small></span><span aria-hidden="true">›</span></a>`
    : me.role === 'care'
    ? `<a class="nurse-go care-go" href="care.html"><span class="emoji" aria-hidden="true">🗂</span><span><b>${th('care.titlePlain')}</b><small>${th('care.homeLead')}</small></span>${careUnread ? `<span class="care-badge">${th('care.unread', { n: careUnread })}</span>` : ''}<span aria-hidden="true">›</span></a>`
    : '';
  $('#staff').innerHTML = staff ? weekHtml() : '';
}

async function load() {
  try {
    if (!me) me = await rootApi('me');
    units = await rootApi('units');
    if (me.role !== 'unit') week = await rootApi('overview');
    if (me.role === 'care') careUnread = (await rootApi('care/reports')).unread;
    fbNew = (await rootApi('feedback').catch(() => ({ newCount: 0 }))).newCount;
  } catch {
    units = [];
  }
  render();
}

document.addEventListener('click', (e) => {
  if (e.target.closest('#logout')) logout();
  const f = e.target.closest('[data-ufilter]');
  if (f) {
    unitFilter = f.dataset.ufilter;
    render();
  }
});

I18N.init();
render();
load();
setInterval(load, 15000);
