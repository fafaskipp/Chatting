#!/usr/bin/env python3
# 説明書を作る — 開発用。tools/manual/shots/*.png（capture.py でとった写真）から、
#   docs/manual-unit-ja.html / manual-nurse-ja.html / manual-care-ja.html と、それぞれの PDF を作る
#   python3 tools/manual/build.py            （PDF は Chrome / Chromium で作る。playwright が必要）
# デザイン：明るい地に、青・赤・黒のネオン（ゲームの画面のような見た目）。字は大きく、黒でくっきり
import asyncio
import base64
import io
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(__file__).parent / 'shots'
DOCS = ROOT / 'docs'
_cache = {}


def img(name, h=None, cls='shot', alt=''):
    """写真を JPEG にして HTML の中に入れる（1つのファイルだけで見られるように）"""
    if name not in _cache:
        im = Image.open(SHOTS / f'{name}.png').convert('RGB')
        if im.width > 1500:
            im = im.resize((1500, round(im.height * 1500 / im.width)), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=84, optimize=True)
        _cache[name] = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    style = f' style="max-height:{h}px"' if h else ''
    return f'<div class="frame"><img class="{cls}" alt="{alt or name}" src="{_cache[name]}"{style}></div>'


def step(n, t, s=''):
    return f'<div class="step"><span class="n">{n}</span><div><div class="t">{t}</div>{f"<div class=s>{s}</div>" if s else ""}</div></div>'


def legend(*rows):
    return '<div class="legend">' + ''.join(f'<div class="row"><span class="n">{i + 1 if not isinstance(r, tuple) else r[0]}</span><span>{r if not isinstance(r, tuple) else r[1]}</span></div>' for i, r in enumerate(rows)) + '</div>'


tip = lambda h: f'<div class="box tip"><span class="tag">TIP</span>{h}</div>'
ok = lambda h: f'<div class="box ok"><span class="tag">OK</span>{h}</div>'
careful = lambda h: f'<div class="box careful"><span class="tag">注意</span>{h}</div>'
two = lambda a, b: f'<div class="two">{a}{b}</div>'


def cap(h, text):
    return f'<div>{h}<p class="cap">{text}</p></div>'


CSS = r"""
:root {
  color-scheme: light;
  --ink: #0c0d14; --muted: #3d4250; --paper: #ffffff; --bg: #eef3ff;
  --blue: #0a84ff; --cyan: #12d6ff; --red: #ff1f5a; --pink: #ff4fa3; --purple: #9b4dff; --lime: #3ddc84; --yellow: #ffd60a; --black: #0b0b12;
  --font: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans JP", system-ui, sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; padding: 18px 10px 40px; color: var(--ink); font-family: var(--font); font-size: 23px; line-height: 1.6;
  background-color: var(--bg);
  background-image: linear-gradient(rgba(10,132,255,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(10,132,255,.07) 1px, transparent 1px);
  background-size: 28px 28px;
}
h1, h2, h3, p { margin: 0; }
b { font-weight: 800; }

/* 1ページ（A4 たて） */
.page {
  position: relative; width: 100%; max-width: 210mm; min-height: 297mm; margin: 0 auto 24px; padding: 0 0 10mm;
  background: var(--paper); border: 3px solid var(--black); border-radius: 18px; overflow: hidden; display: flex; flex-direction: column;
  box-shadow: 0 0 0 4px #fff, 0 0 0 6px var(--acc), 0 0 26px 4px color-mix(in srgb, var(--acc) 45%, transparent);
}
.ph {
  display: flex; align-items: center; gap: 16px; padding: 18px 12mm 16px; background: var(--black); color: #fff; position: relative;
  background-image: radial-gradient(circle at 92% -20%, color-mix(in srgb, var(--acc) 55%, transparent), transparent 55%), linear-gradient(90deg, rgba(255,255,255,.06) 1px, transparent 1px);
  background-size: auto, 22px 22px;
}
.ph::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: linear-gradient(90deg, var(--blue), var(--cyan) 30%, var(--pink) 65%, var(--red)); box-shadow: 0 0 12px var(--cyan); }
.ph .no {
  flex: none; min-width: 74px; padding: 4px 10px 6px; border-radius: 12px; text-align: center; line-height: 1; font-weight: 900;
  background: #fff; color: var(--black); border: 3px solid var(--acc); box-shadow: 0 0 0 2px var(--black), 0 0 16px 3px var(--acc);
}
.ph .no small { display: block; font-size: 13px; letter-spacing: .14em; color: var(--acc2); margin-bottom: 2px; }
.ph .no b { font-size: 34px; }
.ph h1 { font-size: 35px; line-height: 1.25; font-weight: 900; letter-spacing: .02em; text-shadow: 0 0 10px color-mix(in srgb, var(--acc) 75%, transparent); }
.ph .role { margin-left: auto; flex: none; font-size: 16px; font-weight: 800; padding: 4px 12px; border-radius: 999px; border: 2px solid var(--acc); color: #fff; box-shadow: 0 0 10px var(--acc); }
.body { flex: 1; display: flex; flex-direction: column; gap: 14px; padding: 14px 12mm 0; }
.pf { display: flex; justify-content: space-between; align-items: center; margin: 12px 12mm 0; padding-top: 6px; border-top: 3px dotted color-mix(in srgb, var(--acc) 50%, #ccc); color: var(--muted); font-size: 15px; font-weight: 700; }
.pf .pn { color: #fff; background: var(--black); border-radius: 999px; padding: 1px 12px; box-shadow: 0 0 8px var(--acc); }

.lead { font-size: 27px; font-weight: 800; line-height: 1.5; }
.big { font-size: 25px; font-weight: 700; }

/* 写真：黒い枠と、青く光るふち */
.frame { display: flex; justify-content: center; }
.shot { display: block; max-width: 100%; height: auto; border: 3px solid var(--black); border-radius: 12px; box-shadow: 0 0 0 3px #fff, 0 0 0 5px var(--cyan), 0 0 16px 2px rgba(18,214,255,.55); }
.cap { text-align: center; color: var(--muted); font-size: 18px; font-weight: 800; margin-top: 8px; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }

/* 手順と番号（写真の番号と同じ：黒い丸に、青く光る輪） */
.n { flex: none; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; background: var(--black); color: #fff; font-weight: 900; font-size: 25px; border: 3px solid var(--cyan); box-shadow: 0 0 0 2px #fff, 0 0 12px 3px rgba(18,214,255,.8); }
.step { display: flex; gap: 14px; align-items: flex-start; }
.step .t { font-size: 28px; font-weight: 900; line-height: 1.4; }
.step .s { font-size: 23px; margin-top: 2px; color: #1d2130; }
.legend { display: grid; gap: 8px; padding: 12px 14px; border-radius: 14px; background: linear-gradient(135deg, #f4f9ff, #fff5fa); border: 2px solid #dbe6ff; }
.legend .row { display: flex; gap: 12px; align-items: center; font-size: 25px; line-height: 1.4; }
.legend .n { width: 40px; height: 40px; font-size: 21px; }

/* 色つきの箱 */
.box { position: relative; border-radius: 14px; padding: 12px 16px 12px 16px; font-size: 23px; border: 3px solid; background: #fff; }
.box .tag { display: inline-block; margin-right: 10px; padding: 0 10px; border-radius: 8px; font-size: 16px; font-weight: 900; letter-spacing: .08em; color: #fff; vertical-align: 3px; }
.tip { border-color: #ffb800; box-shadow: 0 0 12px rgba(255,184,0,.45); background: #fffbea; }
.tip .tag { background: #e09a00; }
.ok { border-color: var(--lime); box-shadow: 0 0 12px rgba(61,220,132,.5); background: #effcf5; }
.ok .tag { background: #14a85a; }
.careful { border-color: var(--red); box-shadow: 0 0 12px rgba(255,31,90,.5); background: #fff1f5; }
.careful .tag { background: var(--red); }

/* はじめのページ：このマニュアルの中身 */
.hero { display: flex; gap: 18px; align-items: center; padding: 10px 18px; border-radius: 18px; background: var(--black); color: #fff; border: 3px solid var(--acc); box-shadow: 0 0 18px 2px var(--acc); }
.hero .e { font-size: 60px; line-height: 1; filter: drop-shadow(0 0 10px var(--acc)); }
.hero h2 { font-size: 36px; font-weight: 900; text-shadow: 0 0 12px var(--acc); }
.hero p { font-size: 21px; color: #d9e3ff; }
.toc { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; }
.toc a { display: flex; gap: 8px; align-items: center; padding: 4px 10px; border-radius: 10px; text-decoration: none; color: var(--ink); font-size: 18px; line-height: 1.35; font-weight: 800; border: 2px solid #d6def2; background: #fff; }
.toc a:nth-child(4n+1) { border-left: 8px solid var(--blue); }
.toc a:nth-child(4n+2) { border-left: 8px solid var(--red); }
.toc a:nth-child(4n+3) { border-left: 8px solid var(--purple); }
.toc a:nth-child(4n+4) { border-left: 8px solid var(--black); }
.toc .k { flex: none; font-size: 15px; font-weight: 900; color: #fff; background: var(--black); border-radius: 8px; padding: 1px 8px; box-shadow: 0 0 6px var(--acc); }
ul.checks { list-style: none; margin: 0; padding: 0; }
ul.checks { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }
ul.checks li { font-size: 19px; margin: 4px 0; padding-left: 1.5em; position: relative; }
ul.checks li::before { content: "✔"; position: absolute; left: 0; color: #14a85a; font-weight: 900; }

.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.cards .c { border: 3px solid var(--black); border-radius: 16px; padding: 12px 16px; box-shadow: 0 0 0 3px #fff, 0 0 0 5px var(--cc, var(--blue)), 0 0 14px var(--cc, var(--blue)); }
.cards .c:nth-child(2) { --cc: var(--red); } .cards .c:nth-child(3) { --cc: var(--purple); } .cards .c:nth-child(4) { --cc: var(--lime); }
.cards .e { font-size: 50px; text-align: center; line-height: 1.1; }
.cards .h { font-size: 28px; font-weight: 900; text-align: center; }
.cards .d { font-size: 22px; }

table.perm { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 19px; border: 3px solid var(--black); border-radius: 14px; overflow: hidden; }
table.perm th { background: var(--black); color: #fff; padding: 8px; font-size: 19px; }
table.perm td { padding: 4px 8px; border-top: 2px solid #e3e8f5; text-align: center; font-weight: 800; }
table.perm td:first-child { text-align: left; font-weight: 700; }
table.perm tr:nth-child(even) td { background: #f5f8ff; }
table.perm small { display: block; font-size: 15px; color: var(--muted); }
.qa { display: grid; gap: 10px; }
.qa .q { padding: 10px 14px; border-radius: 14px; border: 2px solid #d6def2; font-size: 21px; background: #fff; }
.qa .q h3 { font-size: 24px; font-weight: 900; margin-bottom: 2px; }
.qa .q:nth-child(3n+1) h3::before { content: "Q "; color: var(--blue); }
.qa .q:nth-child(3n+2) h3::before { content: "Q "; color: var(--red); }
.qa .q:nth-child(3n) h3::before { content: "Q "; color: var(--purple); }
ol.rules { margin: 0; padding: 0; list-style: none; counter-reset: r; display: grid; gap: 12px; }
ol.rules li { counter-increment: r; display: flex; gap: 14px; align-items: flex-start; font-size: 24px; }
ol.rules li::before { content: counter(r); flex: none; width: 46px; height: 46px; border-radius: 12px; display: grid; place-items: center; background: var(--black); color: #fff; font-weight: 900; border: 3px solid var(--pink); box-shadow: 0 0 10px var(--pink); }

/* 説明書の中のタブ（アプリの「📖 マニュアル」から開いたとき）では、外の余白を小さく */
@media (max-width: 600px) {
  body { font-size: 19px; padding: 8px 4px 24px; }
  .page { min-height: 0; border-radius: 14px; }
  .ph h1 { font-size: 26px; } .ph .no b { font-size: 26px; } .ph .role { display: none; }
  .step .t { font-size: 22px; } .legend .row { font-size: 19px; } .box { font-size: 18px; }
  .two, .cards, .toc { grid-template-columns: 1fr; }
}
@media print {
  @page { size: A4; margin: 0; }
  body { background: #fff; padding: 0; }
  .page { margin: 0; border-radius: 0; border: none; box-shadow: none; width: 210mm; height: 297mm; min-height: 0; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
"""

ROLES = {
    'unit': {'title': 'ユニットのマニュアル', 'short': 'ユニット', 'icon': '🍊', 'acc': '#0a84ff', 'acc2': '#0a84ff'},
    'nurse': {'title': '看護師のマニュアル', 'short': '看護師', 'icon': '🩺', 'acc': '#ff1f5a', 'acc2': '#ff1f5a'},
    'care': {'title': 'ケアマネジャーのマニュアル', 'short': 'ケアマネジャー', 'icon': '🗂', 'acc': '#9b4dff', 'acc2': '#7a2bff'},
}


def render(role, pages):
    r = ROLES[role]
    total = len(pages)
    out = []
    no = 0
    for i, (title, body, numbered) in enumerate(pages):
        if numbered:
            no += 1
        badge = f'<span class="no"><small>STAGE</small><b>{no:02d}</b></span>' if numbered else f'<span class="no"><small>START</small><b>{r["icon"]}</b></span>'
        out.append(f'''<section class="page" id="p{i + 1}">
  <header class="ph">{badge}<h1>{title}</h1><span class="role">{r["icon"]} {r["short"]}</span></header>
  <div class="body">{body}</div>
  <footer class="pf"><span>📒 介護日記　{r["title"]}</span><span class="pn">{i + 1} / {total}</span></footer>
</section>''')
    return f'''<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>介護日記 {r["title"]}</title>
<style>:root {{ --acc: {r["acc"]}; --acc2: {r["acc2"]}; }}{CSS}</style>
</head>
<body>
{chr(10).join(out)}
</body></html>
'''


def toc_page(role, intro, items, safe):
    r = ROLES[role]
    links = ''.join(f'<a href="#p{p}"><span class="k">{p}</span>{t}</a>' for t, p in items)
    return (
        'このマニュアルの中身',
        f'''<div class="hero"><span class="e">{r["icon"]}</span><div><h2>{r["title"]}</h2><p>{intro}</p></div></div>
        <div class="toc">{links}</div>
        <div class="box ok"><span class="tag">安心</span><ul class="checks">{"".join(f"<li>{s}</li>" for s in safe)}</ul></div>''',
        False,
    )


# ---------------- 共通のページ ----------------
def p_press():
    return ('おしかた・うちかた', f'''
    <div class="cards">
      <div class="c"><div class="e">🖱️</div><div class="h">パソコン</div><div class="d">矢印をボタンに重ねて、左のボタンを <b>「カチッ」と1回</b>。</div></div>
      <div class="c"><div class="e">👆</div><div class="h">タブレット・スマホ</div><div class="d">指で、ボタンを <b>「トン」とかるく</b> さわります。</div></div>
      <div class="c"><div class="e">⌨️</div><div class="h">文字を打つ</div><div class="d">書くところを押すと、キーボードが出ます。ゆっくり1文字ずつで大丈夫。</div></div>
      <div class="c"><div class="e">🎤</div><div class="h">話して入力</div><div class="d">キーボードの 🎤 を押して話すと、文字になります（機種によります）。</div></div>
    </div>
    {tip('<b>ダブルクリック（2回）</b>は、パソコンでアイコンを開くときだけ。ふだんのボタンは1回です。')}
    {tip('ほかの文章を <b>コピー＆はりつけ</b> で書き写せます（ほのぼの の記録も、そのままはれます）。')}''', True)


def p_login(role):
    who = {'unit': '<b>自分のユニット</b>の くだもの', 'nurse': '下の <b>🩺 看護師</b>', 'care': '下の <b>📋 ケアマネジャー</b>'}[role]
    return ('ログインする', f'''
    {step(1, '「📒 介護日記」のアイコンを押します', 'ログインの画面が出ます。')}
    {img('login1', 380)}
    {step(2, f'{who}を押します')}
    {two(img('login2', 300), legend('パスワードを打ちます（「●●●」でかくれます）', '緑の「ログイン」を押します'))}
    {tip('<b>5回</b>まちがえると、<b>1分</b>待ちます。ユニットの端末は <b>30日</b> ログインしたままです。')}''', True)


def p_firstpw(role, extra=''):
    acc = {'unit': img('u-pw', 330), 'nurse': img('n-account', 330), 'care': img('k-account', 330)}[role]
    where = {'unit': 'ユニットの「⚙️ 管理」の下のほう', 'nurse': 'ホームの「🔑 アカウントの設定」', 'care': 'ホームの「🔑 アカウントの設定」'}[role]
    return ('🔑 パスワード（はじめて・変えるとき）', f'''
    <p class="big">はじめのパスワード（IDと同じ）でログインすると、<b>まず この画面</b>が出ます。</p>
    {img('login-first', 330)}
    {legend('「はじめのパスワードのままです」のお知らせ', '今のパスワードと、新しいパスワードを2回打って「🔑 パスワードを変える」')}
    {careful('新しいパスワードは <b>4文字以上</b>。<b>IDと同じ</b>・<b>今と同じ</b>は使えません。変えるまで、ほかの画面は開けません。')}
    <p class="big">あとで変えるときは：{where}</p>
    {extra}''', True)


def p_help(role):
    return ('❓ ガイド・ふりがな・ことば', f'''
    {img('c-topbtns', 130)}
    {legend('<b>❓</b>：今の画面の <b>使い方ガイド</b>。光るボタンを自分で押してためせます', '<b>ふ</b>：漢字に <b>ふりがな</b>。もう一度押すと消えます', '<b>🏠</b>：ホーム（ユニットをえらぶ画面）', '<b>🌐</b>：日本語・インドネシア語・英語')}
    {img('c-guide', 200)}
    <p class="cap">❓ を押したところ。「次へ」で進みます</p>
    {tip('ふりがな・ことばは <b>その端末だけ</b> に残ります。ほかの人の画面は変わりません。')}
    {ok('日本語の記録は、インドネシア語・英語にも自動で訳されます（入っているとき）。訳は <b>参考</b>。大事なことは口でも伝えます。')}''', True)


def p_fb1():
    return ('💬 ご意見ボックス ①　見る・👍👎', f'''
    <p class="big">アプリの <b>困りごと・希望・要望</b> を、全ユニットで出し合う場所です。ホームの <b>💬 ご意見ボックス</b> から開きます。</p>
    {img('fb-list', 440)}
    {legend('<b>状態</b>ごとの数。押すと、その状態だけ', '<b>種類</b>：😣 困りごと・🙏 希望・💡 要望', '<b>👍 賛成・👎 反対</b>：もう一度押すと取り消し', '<b>💬</b>：話し合い（コメント）を開く', '<b>✏️ 書く</b>：新しいご意見')}
    {tip('票は <b>1つのアカウントに1票</b>（ユニットは みんなで1票）。大事なのは数より、<b>声を出すこと</b>です。')}''', True)


def p_fb2():
    return ('💬 ご意見ボックス ②　書く・話し合う', f'''
    {two(cap(img('fb-write', 470), '✏️ 書く'), cap(img('fb-detail', 470), '💬 話し合い'))}
    {legend('<b>どんなこと？</b>（困りごと・希望・要望）', '<b>題名</b>（ひとことで）', '<b>くわしく</b>（なくてもよい）', '<b>📮 送る</b>')}
    {ok('話し合いは <b>だれでも・何回でも</b> 書けます。状態（受付→検討中→承認→対応中→完了／却下）は <b>ケアマネジャー</b> が変えます。')}
    {careful('<b>入居者さんの名前は書かない。</b>だれかを責めない。書いた人の名前は出ず、<b>ユニットの名前だけ</b> 出ます。')}''', True)


def p_rules():
    return ('🤝 みんなで まもる やくそく', '''
    <ol class="rules">
      <li><span><b>事実を短く書く。</b><br>いつ・だれが・何があったか・どうしたか。</span></li>
      <li><span><b>パスワードを人に教えない。</b><br>紙に書いてはらない。忘れたら ケアマネジャーへ。</span></li>
      <li><span><b>ほかのユニットに書いたら、口でも伝える。</b><br>とくに ⭐重要 なことは。</span></li>
      <li><span><b>写真は必要なものだけ。</b><br>ほかの入居者さんが写らないように。</span></li>
      <li><span><b>画面を開いたまま席をはなれない。</b><br>看護師・ケアマネジャーは、使い終わったら「ログアウト」。</span></li>
      <li><span><b>正式な記録は、今までどおり ほのぼの に。</b><br>介護日記は「今、みんなで知っておくこと」の共有です。</span></li>
    </ol>
    <div class="box ok" style="margin-top:8px"><span class="tag">連絡</span><b>わからないときは、聞いてください。</b>聞くのは、はずかしいことではありません。</div>''', False)


def perm_table(highlight):
    rows = [
        ('見る（日付・利用者・予定）', '⭕', '⭕<small>夜勤のペアだけ</small>', '⭕'),
        ('評価・まとめ を見る', '⭕', '✖', '⭕'),
        ('記録を書く', '⭕', '⭕<small>名前は自動</small>', '⭕'),
        ('記録を直す', '⭕', '🔺<small>自分の分だけ</small>', '🔺<small>自分の分だけ</small>'),
        ('記録・予定を消す', '⭕', '✖', '✖'),
        ('予定を入れる', '⭕', '✖', '⭕'),
        ('利用者の登録・退所・ゴミ箱・設定', '⭕', '✖', '✖'),
        ('💬 ご意見ボックス（書く・👍👎・話し合い）', '⭕', '—', '⭕'),
        ('ご意見の状態を変える・非表示', '✖', '—', '🔺<small>ケアマネだけ</small>'),
        ('🗂 退所者・月次報告・移動・設定', '✖', '—', '🔺<small>ケアマネだけ</small>'),
        ('🩺 看護師ページ', '✖', '—', '🔺<small>看護師だけ</small>'),
    ]
    body = ''.join(f'<tr><td>{a}</td><td>{b}</td><td>{c}</td><td>{d}</td></tr>' for a, b, c, d in rows)
    return ('📋 だれが 何を できるか', f'''
    <table class="perm"><tr><th></th><th>自分の<br>ユニット</th><th>ほかの<br>ユニット</th><th>看護師・<br>ケアマネ</th></tr>{body}
    <tr><td>パスワードを変える</td><td colspan="3">⭕ 自分の分（ケアマネジャーは 全員の分）</td></tr></table>
    {ok('<b>記録は、そのユニットのもの</b>です。消せるのは、そのユニットだけです。消しても、記録は残り、ケアマネジャーが見られます。')}
    {highlight}''', False)


def p_trouble(extra):
    base = [
        ('使い方がわからない', '画面の上の <b>❓</b> を押すと、今の画面のガイドが出ます。'),
        ('パスワードを忘れた', 'ケアマネジャーに聞いてください。新しいパスワードを決めてくれます。'),
        ('ログインの画面にもどった', '時間がたつと出ます。もう一度ログインします。'),
        ('「1分待って」と出た', 'パスワードを5回まちがえました。1分待って、ゆっくり打ちます。'),
        ('開かない・動かない', 'サーバーのパソコンの電源・Wi-Fi をたしかめる。パソコン：<b>F5</b>（だめなら <b>Ctrl+F5</b>）。タブレット：上から下へひっぱる。'),
    ]
    qs = ''.join(f'<div class="q"><h3>{q}</h3>{a}</div>' for q, a in base + extra)
    return ('🆘 こまったとき', f'<div class="qa">{qs}</div>', False)


# ---------------- ユニット ----------------
def unit_pages():
    P = []
    P.append(None)  # 目次はあとで
    P.append(p_press())
    P.append(p_login('unit'))
    P.append(p_firstpw('unit'))
    P.append(('画面の見かた', f'''
    {img('u-screen', 560)}
    {legend('<b>青い帯</b>：ユニットの名前。押すと 📱 QRコード', '<b>＋ 記録を書く</b>（いつもここから）', '<b>❓ ガイド・ふ・🏠・🌐</b>', '<b>ならんだボタン</b>：日付・利用者・予定・評価・まとめ・管理・ゴミ箱', '<b>ログイン中のアカウント</b> と「ログアウト」', '<b>見る日</b>：今日・昨日・1週間…')}''', True))
    P.append(('✍️ 記録を書く ①　だれ・種類', f'''
    {step(1, 'オレンジの「＋ 記録を書く」を押します', 'どの画面からでも、右上にあります。')}
    {img('u-newbtn', 120)}
    {step(2, '「だれの記録か」と「種類」を押します', 'みんなに関係することは「全体・共有」。')}
    {img('u-new1', 470)}
    {tip('押すと <b>色がこく</b> なります。まちがえたら、べつのボタンを押しなおせば大丈夫。種類は自分で書いてもよいです。')}''', True))
    P.append(('✍️ 記録を書く ②　内容・名前・保存', f'''
    {two(img('u-new2', 560), legend('<b>内容</b>：いつ・だれが・何があって・どうしたか', '<b>記入者</b>：あなたの名前（例：介護 田中）', '<b>⭐ 重要</b>：みんなに必ず知ってほしいこと（申し送り）', '<b>💾 保存する</b>：押さないと残りません'))}
    {step('✓', '「保存しました ✅」と出たら できあがり')}
    {tip('写真は「📷 写真を追加」から。<b>ほかの入居者さんが写らないように</b>。短い動画もつけられます。')}
    {tip('ヒヤリハット・事故は、ほのぼの に書いた文を <b>コピー＆はりつけ</b> すれば、2回書かなくてすみます。')}''', True))
    P.append(('👀 見る ①　日付で見る', f'''
    {img('u-date', 560)}
    {legend('<b>見る日</b>：今日・昨日・1週間・1か月・すべて', '<b>⭐ 重要だけ</b>：大事な記録だけ出ます', '<b>🔍 詳しく探す</b>：日付・種類・ことばで探す', '<b>記録</b>：新しいものが上')}
    {tip('いちばん上には <b>今日と明日の予定</b> が出ます。')}''', True))
    P.append(('👀 見る ②　その人だけ見る', f'''
    {img('u-patient', 560)}
    {legend('「👤 利用者」を押して、<b>名前のボタン</b>を押します', 'その人の記録だけが出ます')}
    {tip('名前で探すこともできます（ふりがなでもOK）。')}''', True))
    P.append(('🗓 予定（カレンダー）', f'''
    {img('u-cal', 560)}
    {legend('<b>日にちを押す</b>と、その日の予定が下に出ます', '<b>＋ 予定を入れる</b>：日付・内容・だれの予定か を入れて「保存する」')}
    {tip('くり返し（毎週・毎月）もできます。受診の予定は、月次報告の「受診」の数にもなります。')}''', True))
    P.append(('✏️ 直す・消す・修正の記録', f'''
    {img('u-edit', 200)}
    {legend('<b>✏️ 直す</b>：書きなおして「💾 保存する」', '<b>🗑 消す</b>：「消しますか？」と聞かれます → ゴミ箱へ', '<b>✏️ 修正 N回</b>：直した記録。押すと、前の内容が見られます')}
    {img('u-hist', 420)}
    {ok('直しても、<b>前の内容は消えずに残ります</b>（いつ・だれが直したか も）。')}''', True))
    P.append(('🗑 ゴミ箱', f'''
    {img('u-trash', 360)}
    {legend('<b>↩️ 元に戻す</b>：記録が元の場所にもどります')}
    {ok('消しても <b>30日</b> はゴミ箱にあります。30日すぎると画面から見えなくなりますが、<b>記録は残り</b>、ケアマネジャーが見られます。')}
    {careful('「ゴミ箱から消す」を押すと、このユニットの画面にはもどせません。')}''', True))
    P.append(('🔔 ほかの人からの 新しい記録', f'''
    <p class="lead">看護師・ケアマネジャー・夜勤のペアのユニットが書くと、開いたときに お知らせが出ます。</p>
    {img('u-inbox', 520)}
    {legend('<b>✅ 確認しました</b>：読んだら押します（ユニットの全部の端末から消えます）', '<b>あとで</b>：いったん閉じます。また出ます')}
    {tip('書いた人の印がつきます。🩺 看護師　📋 ケアマネジャー　🌙 ほかのユニット')}''', True))
    P.append(('🌙 夜勤 ①　ペアのユニットを見る', f'''
    {step(1, '「📅 日付」のいちばん下のボタンを押します')}
    {img('u-nbbtn', 110)}
    {img('u-pair', 470)}
    {legend('<b>青い帯</b>：ほかのユニットを見ているしるし。「自分のユニットへもどる」で もどります', '<b>＋ 記録を書く</b>：書きたすことは できます')}
    {tip('夜勤のペアは <b>ケアマネジャー</b> が決めます（例：モモ↔うめ、かき↔びわ）。ペア以外のユニットは 🔒 で開けません。')}''', True))
    P.append(('🌙 夜勤 ②　ペアのユニットに書く', f'''
    {img('u-pairnew', 520)}
    {step(1, 'ふつうと同じように書いて「保存する」', '「記入者」は自動で <b>あなたのユニットの名前</b> になります。')}
    {careful('<b>直せるのは、自分が書いた記録だけ</b>。消すことは できません。消したいときは、そのユニットの人に伝えます。')}
    {tip('書いたら、<b>口でも伝えましょう</b>。そのユニットには 🔔 お知らせ が出ます。')}''', True))
    P.append(('🏠 ホーム（ユニットをえらぶ）', f'''
    {img('u-home', 520)}
    {legend('<b>自分のユニット</b>：太い枠。なんでもできます', '<b>夜勤のペア</b>：見る・書きたす', '<b>🔒 見られません</b>：ペアではないユニット', '<b>📖 マニュアル</b>：この本', '<b>💬 ご意見ボックス</b>：アプリへの意見')}
    {ok('<b>📱 スマホで開くとき</b>：上の「📒 介護日記 📱」を押すと QRコード。スマホのカメラで読みます（同じWi-Fi）。')}''', True))
    P.append(('📝 評価・📊 まとめ', f'''
    {two(cap(img('u-report', 560), '📝 評価：利用者ごとの ヒヤリハット・事故・重要'), cap(img('u-summary', 560), '📊 まとめ：1か月の数とグラフ'))}
    {tip('<b>評価</b> は ヒヤリハット と 事故 を分けて出します。会議やカンファレンスの資料に使えます。')}
    {tip('<b>🖨 印刷・PDF</b> で、紙やPDFにできます。')}''', True))
    P.append(('⚙️ 管理 ①　ユニットの名前', f'''
    {img('u-manage', 520)}
    {legend('<b>ユニット・部屋の名前</b>：画面のいちばん上に出る名前')}
    {tip('<b>となりのユニット（夜勤のペア）</b> は、ここでは変えられません。ケアマネジャーが決めます。')}''', True))
    P.append(('⚙️ 管理 ②　利用者の登録・退所', f'''
    {img('u-slots', 520)}
    {legend('<b>利用者の枠</b>：空きの枠に、新しい方を登録します', '<b>🚪 退所</b>：退所・ご逝去のとき。「はい」で枠が空きになります')}
    {ok('<b>記録は消えません。</b>記録・予定・写真・看護の記録は <b>ケアマネジャー</b> に移ります。')}
    {tip('「🗑 削除」は <b>記録が1件もない人</b>（まちがえて登録したとき）だけに出ます。再入所・ユニット移動はケアマネジャーがします。')}''', True))
    P.append(p_help('unit'))
    P.append(p_fb1())
    P.append(p_fb2())
    P.append(perm_table(''))
    P.append(p_trouble([
        ('「直す」「消す」がない', 'ペアのユニットでは、自分が書いた記録だけ直せます。消すのは そのユニットの人にたのみます。'),
        ('まちがえて消した', '「🗑 ゴミ箱」から「↩️ 元に戻す」。30日以内なら大丈夫。'),
        ('ほかのユニットが 🔒 で開かない', '開けるのは、自分のユニットと夜勤のペアだけです。'),
    ]))
    P.append(p_rules())
    items = [(t, i + 1) for i, (t, _, n) in enumerate(P[1:], start=1) if n]
    P[0] = toc_page('unit', '8つのユニットでいっしょに使う「ノート」。気づいたことを書いて、みんなで知っておくための道具です。', items, [
        'ボタンを押しても、こわれません。', '書きまちがえたら「直す」。前の内容も残ります。', '消しても、ゴミ箱に30日。記録は消えずに残ります。', '記録は施設の中のパソコンだけ。インターネットには出ません。'])
    return P


# ---------------- 看護師・ケアマネジャー共通（ユニットの記録） ----------------
def staff_unit_pages(tag, who):
    name = '看護 佐藤' if tag == 'n' else 'ケアマネ 鈴木'
    return [
        ('🏠 ホーム', f'''
        {img(f'{tag}-home', 560)}
        {legend('<b>ログイン中のアカウント</b>・🔑 アカウントの設定・ログアウト', f'<b>{"🩺 看護師ページ" if tag == "n" else "🗂 ケアマネジャーのページ"}</b>（{who}だけ）', '<b>ユニット</b>：押すと、その記録を見る・書く（全部のユニット）', '<b>📖 マニュアル</b>', '<b>💬 ご意見ボックス</b>')}''', True),
        ('🔔 この1週間の大事なこと', f'''
        {img(f'{tag}-week', 600)}
        {legend('<b>ユニット</b>でしぼる（全ユニット・1つのユニット）', '<b>日ごと</b>：今日・昨日…の順。⭐ 重要・⚠️ ヒヤリハット・🚨 事故')}
        {tip('ホームを下へ進むと出ます。押すと、そのユニットの記録が開きます。')}''', True),
        ('👀 ユニットの記録を見る', f'''
        {img(f'{tag}-unit', 560)}
        {legend('<b>＋ 記録を書く</b>', '<b>できること</b>のお知らせ', '<b>見る日</b>：今日・昨日・1週間…（記録は新しいものが上）')}
        {careful('記録・予定を <b>書けます</b>。<b>直せるのは自分が書いたものだけ</b>。<b>消すことは できません</b>（記録はユニットのものです。まちがいはユニットに伝えます）。')}''', True),
        ('✍️ ユニットに記録を書く ①', f'''
        {step(1, '開いたユニットで「＋ 記録を書く」を押します')}
        {img(f'{tag}-new', 520)}
        {legend('<b>だれの記録か</b>（全体・共有 もあります）', '<b>種類</b>（えらぶか、自分で書く）', '<b>内容</b>：いつ・何があって・どうしたか')}''', True),
        ('✍️ ユニットに記録を書く ②', f'''
        {img(f'{tag}-new2', 520)}
        {legend(f'<b>記入者</b>：自分の名前（例：{name}）', '<b>⭐ 重要</b>：ユニットのみんなに必ず知ってほしいとき', '<b>💾 保存する</b>')}
        {ok('書くと、そのユニットには <b>🔔 お知らせ</b> が出ます（「📋 ケアマネジャー」「🩺 看護師」の印つき）。')}
        {tip('大事なことは、口でも伝えましょう。')}''', True),
    ]


def nurse_pages():
    P = [None, p_press(), p_login('nurse'), p_firstpw('nurse')]
    P += staff_unit_pages('n', '看護師')
    P.append(('🩺 看護師ページ ①　チェックリスト', f'''
    <p class="big">ホームの「🩺 看護師ページ」。上のタブで ✅チェックリスト・📝メモ・📜履歴。<b>まだの人が上</b> に出ます。</p>
    {img('n-check', 520)}
    {legend('<b>記入者</b>：自分の名前を1回打つ（7:00 と 20:00 に消えます）', '<b>ユニット・分類</b>でしぼる（赤い数字＝まだの数）', '<b>1人1枚のカード</b>', '<b>○</b>：やったら押す', '<b>＋ 作業を追加</b>')}''', True))
    P.append(('🩺 看護師ページ ②　○を押す・写真', f'''
    {img('n-card', 330)}
    {legend('<b>○</b>：やったら1回押す → 緑の ✓「実施済 時刻・名前」', '<b>📷</b>：処置の写真を足す（何回でも）', '<b>✏️</b>：直す・終える')}
    {step(1, '取り消すときは ✓ を <b>2回</b> 押します', '1回目で「もう一度で取消」。')}
    {tip('<b>赤い枠</b>＝時間をすぎて まだ。<b>次の日</b>は全部 ○ にもどります（作業は残ります）。')}''', True))
    P.append(('🩺 看護師ページ ③　作業を追加する', f'''
    {two(img('n-add', 760), legend('ユニット', '利用者', '分類（ないときは「＋ 分類を追加」）', '作業の内容・📷 写真', '時間：朝・昼・夕・時間指定・就寝前', 'くり返し：毎日・今日のみ・3日間・1週間', '緑の「保存する」'))}
    {tip('<b>1日3回</b>の薬は、朝・昼・夕の3つにします。<b>決まった日だけ</b>の処置は、その日に「今日のみ」で入れます。')}''', True))
    P.append(('🩺 看護師ページ ④　直す・終える', f'''
    {img('n-edit', 560)}
    {legend('治った・やめたときは「治癒で終了」「中止で終了」を <b>2回</b>')}
    {ok('<b>消えません。</b>「📜 履歴」に残ります。')}
    {tip('「今日のみ」「3日間」「1週間」は、期間がおわると <b>自動で履歴へ</b>（期間終了）。')}''', True))
    P.append(('🩺 看護師ページ ⑤　メモ・履歴', f'''
    {two(cap(img('n-memo', 520), '📝 メモ'), cap(img('n-history', 520), '📜 履歴'))}
    {legend('<b>ユニット</b>でしぼる', '<b>もっと見る</b>：その人の全部')}
    {careful('看護師ページの内容は <b>看護師だけ</b> 見られます。ユニットには出ません。正式な記録は、今までどおり書いてください。')}''', True))
    P.append(p_help('nurse'))
    P.append(p_fb1())
    P.append(p_fb2())
    P.append(perm_table(''))
    P.append(p_trouble([('ユニットの記録を消したい', '看護師は消せません。そのユニットに伝えて、ユニットが消します。'), ('チェックリストが ○ にもどった', '次の日は全部 ○ にもどります。作業そのものは残っています。')]))
    P.append(p_rules())
    items = [(t, i + 1) for i, (t, _, n) in enumerate(P[1:], start=1) if n]
    P[0] = toc_page('nurse', '全部のユニットの記録を見て書く・🩺 看護師ページで処置と薬を確認する ためのマニュアルです。', items, [
        'ボタンを押しても、こわれません。', '看護師ページの内容は、看護師だけが見られます。', '処置を終えても消えず、履歴に残ります。', '記録は施設の中のパソコンだけ。インターネットには出ません。'])
    return P


def care_pages():
    P = [None, p_press(), p_login('care'), p_firstpw('care')]
    P += staff_unit_pages('k', 'ケアマネジャー')
    P.append(('🗂 ケアマネジャーのページ', f'''
    <p class="big">ホームの「🗂 ケアマネジャーのページ」。<b>ケアマネジャーだけ</b> 開けます。</p>
    {img('k-tabs', 160)}
    {legend('<b>📄 月次報告</b>：毎月・毎年度の報告', '<b>💬 ご意見</b>：ご意見ボックスの状態を変える', '<b>🚪 退所者</b>：退所した方の記録', '<b>🔀 移動</b>：入所中の方を別のユニットへ', '<b>🗑 削除記録</b>：ユニットで消された記録', '<b>⚙️ 設定</b>：保存期間・夜勤のペア')}''', True))
    P.append(('📄 月次報告 ①　一覧', f'''
    {img('k-reports', 520)}
    {legend('<b>作り直す</b>：月（年度）をえらんで作る。前の版も残ります', '<b>📄 開く（印刷）</b>：PDFのように見る・印刷', '<b>⬇ PDF</b>：PDFのファイル')}
    {ok('<b>毎月1日</b>に前の月の分を自動で作ります。<b>年度報告</b>（4月〜3月）は4月1日。サーバーが止まっていた月も、起動したときに作ります。')}''', True))
    P.append(('📄 月次報告 ②　開く・印刷', f'''
    {img('k-reportview', 600)}
    <p class="big">A4の紙のように出ます。上の <b>🖨 印刷する</b>・<b>⬇ PDF</b>・<b>✕ 閉じる</b>。</p>
    {tip('中身は <b>数だけ</b>（記録・重要・ヒヤリハット・事故・受診・写真・退所）。看護師ページのデータは入りません。')}''', True))
    P.append(('🚪 退所者', f'''
    {two(img('k-archive', 520), img('k-person', 520))}
    {legend('<b>開く</b>：その方の記録・看護の記録・写真', '<b>🏠 再入所</b>：空いている枠へ、記録ごと もどす', '<b>🗑 すべて削除</b>（2回）：保存期間がすぎてから')}
    {careful('<b>保存期間</b>（退所から5年。2年より短くできない）がすぎるまでは、すべて削除・写真の削除は 🔒 でできません。')}''', True))
    P.append(('🔀 ユニット移動・🗑 削除記録', f'''
    {two(cap(img('k-move', 500), '🔀 移動'), cap(img('k-deleted', 500), '🗑 削除記録'))}
    {legend('<b>移動</b>：入所中の方を、記録ごと別のユニットへ（自動でバックアップ）', '<b>削除記録</b>：ユニットで消された記録（見るだけ）。修正の記録も見られます')}''', True))
    P.append(('⚙️ 設定 ①　保存期間', f'''
    {img('k-retention', 470)}
    {legend('<b>年数</b>をえらぶ（はじめは5年。2年〜30年）', '<b>保存</b>：2回押して決まる', '<b>変えた記録</b>：いつ・だれが・何年から何年へ')}
    {careful('年数を変える前に、<b>市町村の条例</b> の年数をたしかめてください。')}''', True))
    P.append(('⚙️ 設定 ②　夜勤のペア', f'''
    {img('k-pairs', 600)}
    {legend('<b>ペア</b>をえらぶ（片方をえらぶと、相手も自動で合わせます）', '<b>ペアを保存する</b>：2回押して決まる')}
    {tip('ユニットのアカウントが見られるのは、<b>自分のユニットとペアのユニットだけ</b>。はじめは モモ↔うめ・かき↔びわ・なし↔ゆず・みかん↔りんご。')}''', True))
    P.append(('💬 ご意見の状態を変える', f'''
    {img('k-feedback', 560)}
    {legend('<b>状態</b>：受付 → 検討中 → 承認 → 対応中 → 完了、または 却下', '<b>ひとこと</b>（却下のときは理由が必要）。話し合いにも出ます', '<b>この状態にする</b>', '<b>🙈 非表示</b>：ルールに合わない投稿（消えずに残り、もどせます）')}''', True))
    P.append(('🔑 全員のアカウント', f'''
    {img('k-account', 600)}
    {legend('<b>自分のパスワード</b>を変える', '<b>全アカウント</b>：名前と、新しいパスワードを決めて「保存」')}
    {tip('パスワードを忘れた人には、新しいパスワードを決めて伝えます。その人は、次のログインで自分のパスワードに変えます。')}''', True))
    P.append(p_help('care'))
    P.append(p_fb1())
    P.append(p_fb2())
    P.append(perm_table(''))
    P.append(p_trouble([('退所者を消せない（🔒）', '保存期間の中です。⚙️ 設定の年数と、退所日をたしかめてください。'), ('月次報告ができていない', '「作り直す」で、その月をえらんで作れます。')]))
    P.append(p_rules())
    items = [(t, i + 1) for i, (t, _, n) in enumerate(P[1:], start=1) if n]
    P[0] = toc_page('care', '全部のユニットの記録・退所者・月次報告・夜勤のペア・ご意見ボックスを まとめて見るためのマニュアルです。', items, [
        '退所者の記録は、保存期間がすぎるまで消せません。', 'ユニットで消された記録も、削除記録で見られます。', '月次報告は自動。作り直しても前の版が残ります。', '記録は施設の中のパソコンだけ。インターネットには出ません。'])
    return P


async def make_pdfs(files):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        p = await br.new_page()
        for f in files:
            await p.goto(f.as_uri())
            await p.wait_for_timeout(500)
            await p.pdf(path=str(f.with_suffix('.pdf')), format='A4', print_background=True, margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'})
            print('  PDF', f.with_suffix('.pdf').name)
        await br.close()


def main():
    files = []
    for role, fn in [('unit', unit_pages), ('nurse', nurse_pages), ('care', care_pages)]:
        html = render(role, fn())
        f = DOCS / f'manual-{role}-ja.html'
        f.write_text(html, encoding='utf-8')
        files.append(f)
        print('  HTML', f.name, f'{len(html) // 1024} KB')
    if '--no-pdf' not in sys.argv:
        asyncio.run(make_pdfs(files))


main()
