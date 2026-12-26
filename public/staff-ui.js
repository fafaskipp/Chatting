'use strict';
// 看護師・ケアマネジャーのページで共通に使う、くだものの絵と小さな部品
// ・ユニットは「色・形・名前」の3つで見分ける（日本語が読みにくい人・色が見分けにくい人のため）
// ・units.json の id に合う絵がないときは、ユニットの色の丸を出す
window.StaffUI = (function () {
  // 上の「ログアウト」ボタン（看護師・ケアマネジャーのページ）
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('.np-logout')) return;
    if (!confirm('ログアウトしますか？')) return;
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch {}
    location.href = '/login.html';
  });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ROUND = 'M3.5 13a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0Z';
  const LEAF = 'M12 7C12 4 14 2.5 17.5 2.5 17 5.5 15 7 12 7Z';
  const FRUIT = {
    momo: ['#f2a0b5', 'M12 21C6 21 3 17 3 12.5 3 8 7 5.5 12 7.5 17 5.5 21 8 21 12.5 21 17 18 21 12 21Z', LEAF, 'M12 8C10 11 10 15 12.5 18'],
    ume: ['#a9cc45', ROUND, 'M12 5C9 5 7 3.5 6.5 1.5 9.5 1 12 2.5 12 5Z', 'M12 5C15 8 15 12 13 16'],
    kaki: ['#ec7a2c', 'M3.5 11C3.5 7.5 7 6.5 12 6.5 17 6.5 20.5 7.5 20.5 11 20.5 17.5 17 21 12 21 7 21 3.5 17.5 3.5 11Z', 'M12 11L9.5 9 5.5 8.5 9 6.5 12 3 15 6.5 18.5 8.5 14.5 9Z', ''],
    biwa: ['#f5b63f', 'M12 3.5C14 3.5 14.5 6.5 16.5 9.5 19.5 14 17.5 21.5 12 21.5 6.5 21.5 4.5 14 7.5 9.5 9.5 6.5 10 3.5 12 3.5Z', 'M12 4C13 1.5 15.5 1 19 2 17.5 4.5 15 5.5 12 4Z', 'M10 19.5L12 17.5 14 19.5'],
    nashi: ['#cdbe62', ROUND, 'M11.2 5L11.7 1.5 13.2 1.5 12.8 5Z', 'M8 11h.01M12 9h.01M16 12h.01M10 15h.01M14 17h.01M7.5 16h.01'],
    yuzu: ['#f2d024', ROUND, 'M12 5C8 5.5 5 4 4 1.5 8 .5 11.5 2 12 5ZM12 5C16 5.5 19 4 20 1.5 16 .5 12.5 2 12 5Z', 'M9 18.5C11 19.3 13 19.3 15 18.5'],
    mikan: ['#f79a1e', 'M2.5 14a9.5 7.5 0 1 0 19 0a9.5 7.5 0 1 0-19 0Z', 'M12 11L10.8 9.2 8.5 8.8 10.5 7.5 12 5 13.5 7.5 15.5 8.8 13.2 9.2Z', 'M7 15h.01M10 18h.01M16 16h.01'],
    ringo: ['#d9483b', 'M12 7.5C9 5 3.5 6 3.5 12 3.5 17 7 21.5 10 21 11.5 20.7 12.5 20.7 14 21 17 21.5 20.5 17 20.5 12 20.5 6 15 5 12 7.5Z', LEAF, ''],
  };
  function fruit(id, color, size = 24) {
    const f = FRUIT[id];
    const svg = (inner) => `<svg class="st-fruit" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24">${inner}</svg>`;
    if (!id) return svg('<path d="M3 4h7v7H3zM14 4h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" fill="#7fb3a4"/>');
    if (!f) return svg(`<circle cx="12" cy="12" r="8.5" fill="${esc(color || '#888')}"/>`);
    return svg(`<path d="${f[1]}" fill="${f[0]}"/><path d="${f[2]}" fill="#4f8a41"/>${f[3] ? `<path d="${f[3]}" fill="none" stroke="#5a3410" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"/>` : ''}`);
  }
  // ユニットのしぼりこみ：広い画面はボタン、スマホはえらぶ欄（どちらか1つだけ出る）
  //   list: [{ id, name, color, n, badge }]（id 空＝全ユニット）、attr: data-… の名前
  function unitBar(list, current, attr) {
    const chips = list
      .map((u) => `<button type="button" data-${attr}="${esc(u.id)}" aria-pressed="${current === u.id}">${fruit(u.id, u.color)}${esc(u.name)}${u.badge || (u.n === undefined ? '' : `<span class="np-badge n">${u.n}</span>`)}</button>`)
      .join('');
    return `<div class="np-filter units" role="group" aria-label="ユニット">${chips}</div>
      <select class="np-input st-sel" data-sel-for="${attr}" aria-label="ユニット">${list.map((u) => `<option value="${esc(u.id)}" ${current === u.id ? 'selected' : ''}>${esc(u.name)}${u.n === undefined ? '' : `（${u.n}）`}</option>`).join('')}</select>`;
  }
  return { fruit, unitBar, esc };
})();
