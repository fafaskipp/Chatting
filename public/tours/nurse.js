'use strict';
// 看護師のページの使い方ガイド（❓）。日本語だけ（ページと同じ）
// ・○（実施）や保存は押させない（本当の記録になるため）。「やってみる」は画面を開く・切りかえるだけ
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  const first = (sel) => () => document.querySelector(sel);

  // 作業・メモを追加する画面（下から出る）
  const SHEET = [
    { el: first('#np-sheet [data-sunit]'), text: 'ユニットをえらびます。押してみましょう。そのユニットの利用者が出ます。', tap: true, after: 400, wait: 2500 },
    { el: first('#np-sheet [data-sperson]'), text: '利用者をえらびます。押してみましょう。', tap: true, after: 400 },
    { el: first('#np-sheet [data-scat]'), text: '分類をえらびます。ない分類は「＋」で新しく作れます。', tap: true, after: 400 },
    { el: '#np-text', text: '内容を書きます。キーボードの 🎤（音声入力）も使えます。' },
    { el: '#np-sheet [data-camsheet]', text: '📷 で写真をつけられます（きずの様子など）。' },
    { el: first('#np-sheet [data-sslot]'), text: '作業：いつするか（朝・昼・夕・時間）をえらびます。' },
    { el: first('#np-sheet [data-srepeat]'), text: '作業：くり返し（毎日・週に何回 など）をえらびます。' },
    { el: '#np-sheet .np-whoami', text: '記入者の名前です。上の「✍️ 記入者」と同じです。' },
    { el: '#np-sheet [data-ssave]', text: 'ふだんは「保存する」で保存します。今は練習なので押しません。' },
    { el: '#np-sheet [data-sclose]', text: '「やめる」を押して、保存しないで閉じましょう。', tap: true, after: 400 },
  ];
  const TOP = [
    { el: '.np-author', text: '✍️ 記入者：はじめに自分の名前を入れます。朝7時と夜20時に空になります（交代のため）。' },
    { el: '.np-tabs', text: 'タブで切りかえます。\n✅ チェックリスト（今日の作業）・📝 メモ・📜 履歴（終わった作業）' },
  ];

  T.define('nurse.check', [
    ...TOP,
    { el: '.np-filters .np-filter.units', text: 'ユニットでしぼります。赤い数字は、まだしていない作業の数です。' },
    { el: () => document.querySelectorAll('.np-filters .np-filter')[1], text: '分類（処置・薬・排便 など）でしぼります。' },
    { el: first('#np-main .np-card'), text: '利用者ごとの作業です。まだしていない人が上に出ます。' },
    { el: first('#np-main [data-done]'), text: '作業をしたら ○ を押します。✓ になり、だれがいつしたか残ります。\nまちがえたときは、もう一度2回押すと取り消せます。\n（練習なので、今は押しません）' },
    { el: first('#np-main [data-camtask]'), text: '📷 で作業の写真を残せます。' },
    { el: first('#np-main [data-edittask]'), text: '✏️ で作業を直したり、終わり（治癒・中止）にしたりします。終わった作業は「履歴」に残ります。' },
    { el: '#np-add', text: '新しい作業を入れる画面を開いてみましょう。押してください。（保存はしません）', tap: true, after: 500 },
    ...SHEET,
    { el: '[data-tour-help]', text: 'わからないときは、いつでも ❓ を押してください。' },
  ]);

  T.define('nurse.memo', [
    ...TOP,
    { el: '.np-filters .np-filter', text: 'ユニットでしぼります。' },
    { el: first('#np-main .np-card'), text: '利用者ごとに、いちばん新しいメモが出ます。押すと前のメモも見られます。' },
    { el: first('#np-main [data-editmemo]'), text: '✏️ でメモを直せます。メモは消せません（記録を残すため）。' },
    { el: first('#np-main .np-gone'), text: '退所した方は、この知らせだけが出ます。記録はケアマネジャーに移り、ケアマネジャーだけが見られます。' },
    { el: '#np-add', text: '新しいメモを入れる画面を開いてみましょう。押してください。（保存はしません）', tap: true, after: 500 },
    ...SHEET,
  ]);

  T.define('nurse.history', [
    ...TOP,
    { el: '.np-filters .np-filter', text: 'ユニットでしぼります。' },
    { el: first('#np-main .np-card'), text: '終わった作業が、利用者ごとに残っています。いつからいつまで・なぜ終わったか（治癒・中止・退所）が見られます。' },
  ]);

  T.define('nurse.sheet', SHEET);

  T.setup({
    context: () => {
      const back = document.getElementById('np-back');
      if (back && !back.hidden) return 'nurse.sheet';
      const tab = document.querySelector('.np-tabs .np-tab.active');
      return 'nurse.' + (tab ? tab.dataset.tab : 'check');
    },
  });
})();
