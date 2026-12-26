'use strict';
// 看護師のページの使い方ガイド（❓）。日本語だけ（ページと同じ）
// ・○（実施）や保存は押させない（本当の記録になるため）。「やってみる」は画面を開く・切りかえるだけ
(function () {
  const T = window.KaigoTour;
  if (!T) return;
  const first = (sel) => () => document.querySelector(sel);

  // 作業・メモを追加する画面
  const SHEET = [
    { el: first('#np-sheet [data-sunit]'), text: 'ユニットをえらびます。押してみましょう。そのユニットの利用者が出ます。', tap: true, after: 400, wait: 2500 },
    { el: first('#np-sheet [data-sperson]'), text: '利用者をえらびます。押してみましょう。', tap: true, after: 400 },
    { el: first('#np-sheet [data-scat]'), text: '種類をえらびます。ない種類は「＋ 種類をふやす」で作れます。', tap: true, after: 400 },
    { el: '#np-text', text: '内容を書きます。キーボードの音声入力も使えます。' },
    { el: first('#np-sheet [data-sslot]'), text: '作業：いつするか（朝・昼・夕・時間）をえらびます。' },
    { el: first('#np-sheet [data-srepeat]'), text: '作業：いつまで続けるか（毎日・今日のみ など）をえらびます。' },
    { el: '#np-sheet .st-pstep', text: '写真をつけられます。カメラで続けてとったり、何枚もまとめてえらんだりできます。まちがえた写真は × で外します。' },
    { el: '#np-foot', text: '左に、まだ入れていないものが出ます。ぜんぶ入ると「保存する」が押せます。今は練習なので保存しません。' },
    { el: '#np-sheet [data-sclose]', text: '「やめる」を押して閉じましょう。', tap: true, after: 400 },
    { el: '#np-pop [data-leave]', text: '書きかけのときは、このように確かめます。「保存しないでやめる」を押してください。', tap: true, after: 400, wait: 800 },
  ];
  const TOP = [
    { el: '.np-author', text: '記入者：はじめに自分の名前をえらびます。一度書いた名前は、次から押すだけです。朝7時と夜20時に空になります（交代のため）。' },
    { el: '.np-tabs', text: 'メニューで切りかえます。\nチェックリスト（今日の作業）・メモ・履歴（終わった作業）' },
  ];

  T.define('nurse.check', [
    ...TOP,
    { el: '.st-prog', text: '今日の作業が、どこまで終わったかが分かります。右の赤い字は、時間をすぎた作業の数です。' },
    { el: '.st-sels', text: 'ユニットと種類でしぼります。数字は、まだしていない作業の数です。' },
    { el: '.st-order', text: '「時間の順」は急ぐものから、「ユニットの順」はまわる順に見るときに使います。' },
    { el: first('#np-main [data-done]'), text: '作業をしたら、この丸を押します。「おわり」になり、だれがいつしたか残ります。\nまちがえたときは、すぐ下に出る「元にもどす」を押すか、丸を2回押します。\n（練習なので、今は押しません）' },
    { el: first('#np-main [data-camtask]'), text: '写真を見たり、何枚もふやしたりできます。日ごとに見る・前と後をくらべることもできます。' },
    { el: first('#np-main [data-edittask]'), text: '「くわしく」で、内容を直したり、作業を終わり（治った・中止）にしたりします。終わった作業は「履歴」に残ります。' },
    { el: '#np-add', text: '新しい作業を入れる画面を開いてみましょう。押してください。（保存はしません）', tap: true, after: 500 },
    ...SHEET,
    { el: '[data-tour-help]', text: 'わからないときは、いつでも「使い方」を押してください。' },
  ]);

  T.define('nurse.memo', [
    ...TOP,
    { el: '.np-filters', text: 'ユニットでしぼります。' },
    { el: first('#np-main .np-card'), text: '利用者ごとに、いちばん新しいメモが出ます。「前のメモを見る」で、前のメモも見られます。' },
    { el: first('#np-main [data-editmemo]'), text: '「直す」でメモを直せます。メモは消せません（記録を残すため）。' },
    { el: first('#np-main .np-gone'), text: '退所した方は、この知らせだけが出ます。記録はケアマネジャーに移り、ケアマネジャーだけが見られます。' },
    { el: '#np-add', text: '新しいメモを入れる画面を開いてみましょう。押してください。（保存はしません）', tap: true, after: 500 },
    ...SHEET,
  ]);

  T.define('nurse.history', [
    ...TOP,
    { el: '.np-filters', text: 'ユニットでしぼります。' },
    { el: first('#np-main .np-card'), text: '終わった作業が、利用者ごとに残っています。いつからいつまで・なぜ終わったか（治った・中止・退所）が見られます。写真は、前と後をくらべられます。' },
  ]);

  T.define('nurse.sheet', SHEET);

  // くわしく（1つの作業）
  T.define('nurse.detail', [
    { el: '.st-info', text: 'この作業の内容です。ここで「おわり」にしたり、内容や時間を直したりします。' },
    { el: '.st-end', text: 'もうしない作業は、「治った」か「中止」を2回押すと、履歴に移ります。写真も残ります。今は押しません。' },
    { el: '#np-photos .st-tray', text: '写真は、カメラで続けてとるか、何枚もまとめてえらびます。「保存する」を押すまでは保存されません。' },
    { el: '#np-photos .st-seg', text: '「日ごとに見る」と「くらべる」を切りかえます。「くらべる」では、前の写真と後の写真をならべて見られます。' },
    { el: '[data-back]', text: '一覧にもどりましょう。押してください。', tap: true, after: 400 },
  ]);

  T.setup({
    context: () => {
      const back = document.getElementById('np-back');
      if (back && !back.hidden) return 'nurse.sheet';
      if (document.querySelector('#np-main [data-back]')) return 'nurse.detail';
      const tab = document.querySelector('.np-tabs .np-tab.active');
      return 'nurse.' + (tab ? tab.dataset.tab : 'check');
    },
  });
})();
