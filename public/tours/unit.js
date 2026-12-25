'use strict';
// ユニットの画面の使い方ガイド（❓）。文章は lang/*.js の tour.u.* にある（日本語・インドネシア語・英語）
// ・tap: true の手順は、本人に押してもらう（押しても保存されないものだけ）
// ・保存ボタンは「見るだけ」。入力画面は最後に「やめる」で閉じる
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  const first = (sel) => () => document.querySelector(sel);

  // 上の帯（どの画面でも同じ）
  const TOP = [
    { el: '#btn-lang', text: 'tour.u.lang' },
    { el: '#btn-furi', text: 'tour.u.furi' },
    { el: 'h1[data-qr]', text: 'tour.u.qr' },
    { el: '[data-tour-help]', text: 'tour.u.help' },
  ];

  // 記録を書く画面
  const NOTE = [
    { el: '#note-form .row', text: 'tour.u.nDate', wait: 2500 },
    { el: first('#nform-patients .choice'), text: 'tour.u.nWho', tap: true },
    { el: first('#nform-categories button'), text: 'tour.u.nCat', tap: true },
    { el: '#note-form textarea[name="text"]', text: 'tour.u.nText' },
    { el: '#note-form .btn-media', text: 'tour.u.nPhoto' },
    { el: '#note-form input[name="author"]', text: 'tour.u.nAuthor' },
    { el: '#note-form .check.big', text: 'tour.u.nImportant' },
    { el: '#nform-save', text: 'tour.u.nSave' },
    { el: '#nform-cancel', text: 'tour.u.nCancel', tap: true, after: 500 },
  ];

  // 予定を入れる画面
  const EVENT = [
    { el: '#event-form .row', text: 'tour.u.eDate', wait: 2500 },
    { el: '#event-form input[name="title"]', text: 'tour.u.eTitle' },
    { el: first('#eform-patients .choice'), text: 'tour.u.eWho', tap: true },
    { el: '#eform-repeat', text: 'tour.u.eRepeat' },
    { el: '#event-form textarea[name="memo"]', text: 'tour.u.eMemo' },
    { el: '#eform-note-wrap', text: 'tour.u.eAlso' },
    { el: '#event-form .btn-save', text: 'tour.u.eSave' },
    { el: '#eform-cancel', text: 'tour.u.eCancel', tap: true, after: 500 },
  ];

  // 利用者を登録する画面
  const PATIENT = [
    { el: '#patient-form input[name="name"]', text: 'tour.u.pName', wait: 2500 },
    { el: '#patient-form input[name="kana"]', text: 'tour.u.pKana' },
    { el: '#patient-form input[name="room"]', text: 'tour.u.pRoom' },
    { el: '#patient-form textarea[name="memo"]', text: 'tour.u.pMemo' },
    { el: '#patient-form .btn-save', text: 'tour.u.pSave' },
    { el: '#pform-cancel', text: 'tour.u.pCancel', tap: true, after: 500 },
  ];

  T.define('unit.date', [
    { el: 'nav.tabs', text: 'tour.u.tabs', title: 'tour.u.dateTitle' },
    { el: '#btn-new', text: 'tour.u.new' },
    { el: '[data-range="week"]', text: 'tour.u.range', tap: true, after: 600 },
    { el: '#view-date .check', text: 'tour.u.important' },
    { el: '#date-more > summary', text: 'tour.u.more' },
    { el: first('#date-list .note'), text: 'tour.u.note' },
    { el: first('#date-list [data-edit]'), text: 'tour.u.edit' },
    { el: '#view-date [data-print]', text: 'tour.u.print' },
    { el: '#neighbor > *', text: 'tour.u.neighbor' },
    { el: '#btn-new', text: 'tour.u.newTry', tap: true, after: 600 },
    ...NOTE,
    ...TOP,
  ]);

  T.define('unit.patient', [
    { el: 'nav.tabs [data-view="patient"]', text: 'tour.u.ptTab', title: 'tour.u.ptTitle' },
    { el: '#patient-search', text: 'tour.u.ptSearch' },
    { el: first('#patient-buttons .pbtn'), text: 'tour.u.ptPick', tap: true, after: 700 },
    { el: '#patient-head > *', text: 'tour.u.ptHead', wait: 2500 },
    { el: '#patient-toolbar .month-nav', text: 'tour.u.month' },
    { el: first('#patient-list .note'), text: 'tour.u.ptList' },
    { el: '#patient-toolbar [data-print]', text: 'tour.u.ptPrint' },
  ]);

  T.define('unit.cal', [
    { el: '#view-cal .month-nav', text: 'tour.u.month', title: 'tour.u.calTitle' },
    { el: '#cal-grid', text: 'tour.u.calGrid' },
    { el: () => document.querySelector('#cal-grid .cal-cell.today') || document.querySelector('#cal-grid .cal-cell[data-day]'), text: 'tour.u.calDay', tap: true, after: 600 },
    { el: '#cal-day > *', text: 'tour.u.calDayList', wait: 2000 },
    { el: '#cal-list', text: 'tour.u.calList' },
    { el: '#view-cal [data-eadd]', text: 'tour.u.calAdd', tap: true, after: 600 },
    ...EVENT,
  ]);

  T.define('unit.report', [
    { el: '#view-report .month-nav', text: 'tour.u.month', title: 'tour.u.repTitle' },
    { el: '#view-report .sub-hint', text: 'tour.u.repHint' },
    { el: first('#rep-body .rep-block'), text: 'tour.u.repBody' },
    { el: '#view-report [data-print]', text: 'tour.u.print' },
  ]);

  T.define('unit.summary', [
    { el: '#view-summary .month-nav', text: 'tour.u.month', title: 'tour.u.sumTitle' },
    { el: '#sum-patient', text: 'tour.u.sumPerson' },
    { el: '#sum-body > *', text: 'tour.u.sumBody' },
    { el: '#view-summary [data-print]', text: 'tour.u.print' },
  ]);

  T.define('unit.manage', [
    { el: '#unit-form', text: 'tour.u.mUnit', title: 'tour.u.mTitle' },
    { el: '#slot-hint', text: 'tour.u.mHint' },
    { el: first('#slot-list .slot:not(.empty-slot)'), text: 'tour.u.mSlot' },
    { el: first('#slot-list [data-pedit]'), text: 'tour.u.mEdit' },
    { el: first('#slot-list [data-pleave]'), text: 'tour.u.mLeave' },
    { el: first('#slot-list [data-pdel]'), text: 'tour.u.mDel' },
    { el: first('#slot-list [data-padd]'), text: 'tour.u.mAdd', tap: true, after: 600 },
    ...PATIENT,
    { el: '#pw-form', text: 'tour.u.mPw' },
  ]);

  T.define('unit.trash', [
    { el: '#trash-hint', text: 'tour.u.trHint', title: 'tour.u.trTitle' },
    { el: first('#trash-body .note, #trash-body .card, #trash-body article'), text: 'tour.u.trItem' },
    { el: first('#trash-body button'), text: 'tour.u.trRestore' },
  ]);

  // 入力画面が開いているときに ❓ を押したら、その画面のガイド
  T.define('unit.note', NOTE);
  T.define('unit.event', EVENT);
  T.define('unit.pform', PATIENT);

  T.setup({
    tr: (s) => (window.I18N && I18N.has(s) ? I18N.t(s) : s),
    labels: { next: 'tour.next', back: 'tour.back', end: 'tour.end', skip: 'tour.skip', tapHere: 'tour.tapHere', done: 'tour.done', none: 'tour.none', help: 'tour.help' },
    context: () => {
      if (document.querySelector('#note-dialog[open]')) return 'unit.note';
      if (document.querySelector('#event-dialog[open]')) return 'unit.event';
      if (document.querySelector('#patient-dialog[open]')) return 'unit.pform';
      const tab = document.querySelector('nav.tabs .tab.active');
      return 'unit.' + (tab ? tab.dataset.view : 'date');
    },
  });
})();
