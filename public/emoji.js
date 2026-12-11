// 絵文字（メニューのアイコン）を、色つき絵文字のない端末でも出す。
// Raspberry Pi OS などは色つき絵文字の字形を持たないため、アイコンが空白になる。
// その時だけ、アプリに入っている小さな絵文字フォント（fonts/kaigo-emoji.woff2）を使う。
// iPad・Windows・Android など、端末の絵文字がある時は何もしない。
(function () {
  'use strict';
  var KEY = 'kaigo-emoji';
  function forced() {
    try {
      var q = new URLSearchParams(location.search).get('emoji');
      if (q === 'bundled' || q === 'system') localStorage.setItem(KEY, q);
      if (q === 'auto') localStorage.removeItem(KEY);
      return localStorage.getItem(KEY);
    } catch (e) { return null; }
  }
  // 色つきの絵文字が描けるかを、小さなキャンバスで確かめる
  function hasColorEmoji() {
    try {
      var c = document.createElement('canvas');
      c.width = c.height = 32;
      var g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return true;
      g.textBaseline = 'top';
      g.font = '28px sans-serif';
      g.fillStyle = '#000';
      g.fillText('📅', 0, 0); // 📅
      var d = g.getImageData(0, 0, 32, 32).data;
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0 && (Math.abs(d[i] - d[i + 1]) > 20 || Math.abs(d[i + 1] - d[i + 2]) > 20)) return true;
      }
      return false;
    } catch (e) { return true; }
  }
  var mode = forced();
  if (mode === 'system') return;
  if (mode !== 'bundled' && hasColorEmoji()) return;

  var ranges = window.KAIGO_EMOJI_RANGES;
  var style = document.createElement('style');
  style.textContent = '@font-face{font-family:"KaigoEmoji";src:url("/fonts/kaigo-emoji.woff2") format("woff2");font-display:swap;' +
    (ranges ? 'unicode-range:' + ranges + ';' : '') + '}';
  document.head.appendChild(style);
  document.documentElement.classList.add('emoji-fallback');

  // ページの文字の指定の先頭に KaigoEmoji を足す（絵文字の文字だけがこのフォントになる）
  function apply() {
    var body = document.body;
    var fam = getComputedStyle(body).fontFamily || 'sans-serif';
    if (fam.indexOf('KaigoEmoji') === -1) body.style.fontFamily = '"KaigoEmoji", ' + fam;
  }
  if (document.body) apply();
  else document.addEventListener('DOMContentLoaded', apply);
})();
