'use strict';
// ホーム（ユニットをえらぶ画面）の使い方ガイド（❓）。文章は lang/*.js の tour.h.*
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  T.define('home', [
    { el: () => document.querySelector('#units .unit'), text: 'tour.h.units', wait: 2500 },
    { el: '.fb-tile', text: 'tour.h.fb' },
    { el: '#nurse-link > a', text: 'tour.h.staff' },
    { el: '#staff > *', text: 'tour.h.week' },
    { el: '.langs', text: 'tour.h.langs' },
    { el: '#who', text: 'tour.h.who' },
    { el: 'header .brand', text: 'tour.h.qr' },
    { el: '[data-tour-help]', text: 'tour.h.help' },
  ]);
  T.setup({
    tr: (s) => (window.I18N && I18N.has(s) ? I18N.t(s) : s),
    labels: { next: 'tour.next', back: 'tour.back', end: 'tour.end', skip: 'tour.skip', tapHere: 'tour.tapHere', done: 'tour.done', none: 'tour.none', help: 'tour.help' },
    context: () => 'home',
  });
})();
