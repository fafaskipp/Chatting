'use strict';
// ケアマネジャーのページの使い方ガイド（❓）。日本語だけ（ページと同じ）
// ・削除・再入所・移動・報告を作る は押させない（本当に変わるため）。「やってみる」は開く・切りかえるだけ
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  const first = (sel) => () => document.querySelector(sel);

  const TABS = { el: '.np-tabs', text: 'タブで切りかえます。\n📄 月次報告・🚪 退所者・🔀 ユニット移動・🗑 削除記録・⚙️ 設定' };

  // 退所者を開いたあと
  const PERSON = [
    { el: first('#cm-main .np-card'), text: '退所日・データの大きさです。記録は見るだけで、直せません。', wait: 2500 },
    { el: '[data-readmit]', text: '🏠 再入所：空いている枠へ、記録ごと戻します。ユニットからまた見えるようになります。' },
    { el: '[data-trash]', text: '🗑 すべて削除：保存期間（⚙️ 設定、はじめは5年）がすぎてから押せます。🔒 のあいだは押せません。2回押すとゴミ箱へ。30日たち、しかも退所した月の月次報告ができてから完全に消えます。それまでは戻せます。' },
    { el: '.cm-subtabs', text: '3つに分かれています。ユニットの記録・看護の記録・写真と動画。' },
    { el: first('#cm-main .cm-month'), text: '記録は「年 → 月」にまとまっています。月を押すと開いたり閉じたりします。' },
    { el: '[data-sub="nurse"]', text: '看護の記録を見てみましょう。押してください。', tap: true, after: 400 },
    { el: () => document.querySelector('#cm-main .cm-month') || document.querySelector('#cm-main .cm-year'), text: '看護師のメモと、終わった作業です（見るだけ）。', wait: 1500 },
    { el: '[data-sub="photo"]', text: '写真・動画を見てみましょう。押してください。', tap: true, after: 900 },
    { el: () => document.querySelector('#cm-main .cm-gallery') || document.querySelector('#cm-main .np-empty'), text: 'ユニットと看護の写真・動画です。「看護」の印は看護師の写真です。押すと大きく見られます。', wait: 2500 },
    { el: first('#cm-main [data-sel]'), text: '左上の丸を押して選ぶと、選んだものだけ消せます。消した写真は戻せません（記録の文は残ります）。' },
    { el: '.cm-gtools', text: '「選んだものを削除」「すべて削除」はどちらも2回押します。' },
    { el: '[data-back]', text: '一覧へ戻りましょう。押してください。', tap: true, after: 500 },
  ];

  T.define('care.reports', [
    TABS,
    { el: '.cm-make .np-note', text: '月次報告は毎月1日に、前の月の分を自動で作ります。年度報告（4月〜3月）は4月1日です。' },
    { el: '.cm-makerow', text: '前の月の報告を作る・作り直すときに使います。作り直すと新しい版ができ、前の版も残ります。（2回押します）' },
    { el: first('#cm-main .cm-rep'), text: '報告の一覧です。「未読」はまだ開いていない報告です。数は作った時点のまま変わりません。' },
    { el: first('#cm-main [data-open]'), text: '📄 開く（印刷）で、PDFと同じ形で見られます。上の「🖨 印刷する」で印刷、「⬇ PDF」で保存できます。開くと既読になります。' },
    { el: first('#cm-main .cm-old'), text: '前の版はここに残っています。' },
    { el: '[data-tour-help]', text: 'わからないときは、いつでも ❓ を押してください。' },
  ]);

  T.define('care.archive', [
    TABS,
    { el: '#cm-main .np-filter', text: 'ユニットでしぼります。' },
    { el: first('#cm-main .cm-intrash'), text: 'ゴミ箱に入っている人です。「ゴミ箱から戻す」で戻せます。' },
    { el: first('#cm-main [data-person]'), text: '退所した方の記録を開いてみましょう。押してください。', tap: true, after: 900 },
    ...PERSON,
  ]);

  T.define('care.person', PERSON);

  // 再入所・ユニット移動の画面
  const SHEET = [
    { el: () => document.querySelectorAll('#cm-sheet .np-step')[0], text: 'どのユニットへ入れるか、えらびます。空きがないユニットは押せません。', wait: 2000 },
    { el: () => document.querySelectorAll('#cm-sheet .np-step')[1], text: '空いている枠（No.）をえらびます。' },
    { el: '#cm-sheet [data-ssave]', text: 'このボタンで実行します。移す前に、自動でバックアップを取ります。今は押しません。' },
    { el: '#cm-sheet [data-cancel]', text: '「やめる」を押して閉じましょう。', tap: true, after: 400 },
  ];

  T.define('care.move', [
    TABS,
    { el: '#cm-main .np-filter', text: 'ユニットでしぼります。' },
    { el: first('#cm-main .cm-mrow'), text: '入所中の方です。記録・予定・写真・看護の記録ごと、別のユニットへ移せます。' },
    { el: first('#cm-main [data-move]'), text: '移動の画面を開いてみましょう。押してください。（移動はしません）', tap: true, after: 500 },
    ...SHEET,
  ]);
  T.define('care.sheet', SHEET);

  T.define('care.settings', [
    TABS,
    { el: '.cm-set .np-note', text: '退所者の記録の保存期間です。この年数がすぎるまでは、記録も写真も削除できません。' },
    { el: '#cm-years', text: '年数をえらびます。はじめは5年。2年（国の基準）より短くはできません。条例の年数を確かめてから変えてください。' },
    { el: '#cm-years-save', text: '2回押すと保存します。今は押しません。' },
    { el: '.cm-set h3', text: 'いつ・だれが年数を変えたかが、ここに残ります。' },
    { el: '.cm-pairs', text: '🌙 夜勤のペア：ユニットのアカウントが見られるのは、自分のユニットとペアのユニットだけです。片方をえらぶと、相手も自動で合わせます。「ペアを保存する」を2回押すと決まります。' },
  ]);

  T.define('care.feedback', [
    TABS,
    { el: '#cm-fb', text: '💬 ご意見ボックス：全ユニットから届いた、アプリへの困りごと・希望・要望です。1つを開くと、中身・👍 / 👎 の数・話し合いが見られます。' },
    { el: '#cm-fb', text: '開いた画面の「📋 ケアマネジャー：状態を変える」で、受付 → 検討中 → 承認 → 対応中 → 完了、または却下（理由が必要）にします。変えたことは話し合いにも残ります。' },
    { el: '#cm-fb', text: 'ルールに合わない投稿・コメントは 🙈 で非表示にできます。消えずに残り、もどせます。' },
  ]);

  T.define('care.deleted', [
    TABS,
    { el: '#cm-main .np-filter', text: 'ユニットでしぼります。' },
    { el: first('#cm-main .np-card'), text: 'ユニットで消された記録です。消えずに残っています。だれが・いつ消したか、修正の記録も見られます。ここでは見るだけです。' },
  ]);

  T.setup({
    context: () => {
      const back = document.getElementById('cm-back');
      if (back && !back.hidden) return 'care.sheet';
      const tab = document.querySelector('.np-tabs .np-tab.active');
      const name = tab ? tab.dataset.tab : 'reports';
      if (name === 'archive' && document.querySelector('[data-back]')) return 'care.person';
      return 'care.' + name;
    },
  });
})();
