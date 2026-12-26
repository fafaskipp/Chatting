'use strict';
// ご意見ボックスの使い方ガイド（❓）。文章は lang/*.js の tour.f.*
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  T.define('feedback', [
    { el: '#fb-rules', text: 'tour.f.rules' },
    { el: '#fb-stats', text: 'tour.f.stats' },
    { el: '.fb-tools', text: 'tour.f.kinds' },
    { el: () => document.querySelector('#fb-list .fb-card'), text: 'tour.f.card', wait: 2500 },
    { el: '#fb-new', text: 'tour.f.write' },
    { el: '[data-tour-help]', text: 'tour.h.help' },
  ]);
  T.setup({
    tr: (s) => (window.I18N && I18N.has(s) ? I18N.t(s) : s),
    labels: { next: 'tour.next', back: 'tour.back', end: 'tour.end', skip: 'tour.skip', tapHere: 'tour.tapHere', done: 'tour.done', none: 'tour.none', help: 'tour.help' },
    context: () => 'feedback',
  });
})();
