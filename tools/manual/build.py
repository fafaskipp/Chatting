#!/usr/bin/env python3
# 説明書を作る — 開発用。tools/manual/shots/*.png（capture.py でとった写真）から、
#   docs/manual-unit-ja.html / manual-nurse-ja.html / manual-care-ja.html と、それぞれの PDF を作る
#   python3 tools/manual/build.py http://localhost:3920   （PDF はデモのサーバーから開いて Chrome で作る。playwright が必要）
# デザイン：白い紙に黒い字、色は青1色（注意だけ赤）。字は BIZ UDPゴシックで大きく。飾りは少なく、中身が目立つように
import asyncio
import base64
import io
import re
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


tip = lambda h: f'<div class="box tip"><span class="tag">ポイント</span>{h}</div>'
ok = lambda h: f'<div class="box ok"><span class="tag">安心</span>{h}</div>'
careful = lambda h: f'<div class="box careful"><span class="tag">注意</span>{h}</div>'
two = lambda a, b: f'<div class="two">{a}{b}</div>'


def cap(h, text):
    return f'<div>{h}<p class="cap">{text}</p></div>'


CSS = r"""
@font-face { font-family: "BIZ UDPGothic Kaigo"; font-weight: 400; src: url(/fonts/biz-udpgothic-jp-400.woff2) format("woff2"); }
@font-face { font-family: "BIZ UDPGothic Kaigo"; font-weight: 700; src: url(/fonts/biz-udpgothic-jp-700.woff2) format("woff2"); }
:root {
  color-scheme: light;
  --ink: #1b2430; --muted: #556070; --line: #d8dee6; --soft: #f4f6f9; --paper: #fff;
  --acc: #1f5fd1; --acc-soft: #eef3fc; --red: #c62828; --red-soft: #fdf1f1;
  --font: "BIZ UDPGothic Kaigo", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; padding: 18px 10px 40px; color: var(--ink); font-family: var(--font); font-size: 22px; line-height: 1.65;
  background-color: #eef1f5;
  background-image: linear-gradient(rgba(31,95,209,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(31,95,209,.05) 1px, transparent 1px);
  background-size: 24px 24px;
}
h1, h2, h3, p { margin: 0; }
b { font-weight: 700; }

/* 1ページ（A4 たて） */
.page { position: relative; width: 100%; max-width: 210mm; min-height: 297mm; margin: 0 auto 20px; padding: 0 0 9mm; background: var(--paper);
  border: 1px solid var(--line); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 1px 3px rgba(20,30,50,.08); }
.ph { padding: 13mm 14mm 0; }
.ph .meta { display: flex; justify-content: space-between; align-items: center; font-size: 15px; font-weight: 700; letter-spacing: .12em; color: var(--acc); }
.ph .meta .role { letter-spacing: .04em; color: var(--muted); font-weight: 400; }
.ph h1 { margin-top: 6px; padding-bottom: 12px; font-size: 32px; line-height: 1.3; font-weight: 700; border-bottom: 1px solid var(--line); position: relative; }
.ph h1::after { content: ""; position: absolute; left: 0; bottom: -2px; width: 56px; height: 3px; background: var(--acc); }
.body { flex: 1; display: flex; flex-direction: column; gap: 14px; padding: 16px 14mm 0; }
.pf { display: flex; justify-content: space-between; margin: 10px 14mm 0; padding-top: 8px; border-top: 1px solid var(--line); color: var(--muted); font-size: 14px; }

.lead { font-size: 25px; font-weight: 700; line-height: 1.55; }
.big { font-size: 23px; }

.frame { display: flex; justify-content: center; }
.shot { display: block; max-width: 100%; height: auto; border: 1px solid #c4ccd7; border-radius: 6px; }
.cap { text-align: center; color: var(--muted); font-size: 17px; margin-top: 6px; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }

/* 番号（写真の番号と同じ：青い丸に白い数字） */
.n { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--acc); color: #fff; font-weight: 700; font-size: 21px; }
.step { display: flex; gap: 14px; align-items: flex-start; }
.step .t { font-size: 25px; font-weight: 700; line-height: 1.45; padding-top: 2px; }
.step .s { font-size: 21px; margin-top: 2px; color: var(--muted); }
.legend { display: grid; gap: 7px; padding: 12px 14px; border-radius: 8px; background: var(--soft); }
.legend .row { display: flex; gap: 12px; align-items: center; font-size: 22px; line-height: 1.45; }
.legend .n { width: 34px; height: 34px; font-size: 18px; }

.box { border-radius: 6px; padding: 10px 16px; font-size: 21px; background: var(--acc-soft); border-left: 5px solid var(--acc); }
.box .tag { display: block; font-size: 15px; font-weight: 700; letter-spacing: .1em; color: var(--acc); margin-bottom: 2px; }
.ok { background: var(--soft); border-left-color: var(--ink); }
.ok .tag { color: var(--ink); }
.careful { background: var(--red-soft); border-left-color: var(--red); }
.careful .tag { color: var(--red); }

/* はじめのページ：このマニュアルの中身 */
.hero { padding: 4px 0 6px; }
.hero h2 { font-size: 34px; font-weight: 700; }
.hero p { font-size: 21px; color: var(--muted); margin-top: 4px; }
.toc { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; border-top: 1px solid var(--line); }
.toc a { display: flex; gap: 12px; align-items: baseline; padding: 6px 2px; border-bottom: 1px solid var(--line); text-decoration: none; color: var(--ink); font-size: 18px; line-height: 1.4; }
.toc .k { flex: none; width: 2em; font-weight: 700; color: var(--acc); text-align: right; font-variant-numeric: tabular-nums; }
ul.checks { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }
ul.checks li { font-size: 19px; margin: 3px 0; padding-left: 1.3em; position: relative; }
ul.checks li::before { content: "✓"; position: absolute; left: 0; color: var(--acc); font-weight: 700; }

.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.cards .c { border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; }
.cards .e { font-size: 40px; line-height: 1.1; }
.cards .h { font-size: 24px; font-weight: 700; margin: 4px 0 2px; }
.cards .d { font-size: 20px; color: var(--ink); }

table.perm { width: 100%; border-collapse: collapse; font-size: 19px; }
table.perm th { background: var(--soft); padding: 8px 6px; font-size: 17px; border-bottom: 2px solid var(--ink); }
table.perm td { padding: 5px 8px; border-bottom: 1px solid var(--line); text-align: center; font-weight: 700; }
table.perm td:first-child { text-align: left; font-weight: 400; }
table.perm small { display: block; font-size: 14px; color: var(--muted); font-weight: 400; }
.qa { display: grid; gap: 0; border-top: 1px solid var(--line); }
.qa .q { padding: 9px 2px; border-bottom: 1px solid var(--line); font-size: 20px; }
.qa .q h3 { font-size: 22px; font-weight: 700; margin-bottom: 2px; }
.qa .q h3::before { content: "Q. "; color: var(--acc); }
ol.rules { margin: 0; padding: 0; list-style: none; counter-reset: r; display: grid; gap: 14px; }
ol.rules li { counter-increment: r; display: flex; gap: 14px; align-items: flex-start; font-size: 22px; }
ol.rules li::before { content: counter(r); flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--acc); color: #fff; font-weight: 700; }

@media (max-width: 600px) {
  body { font-size: 18px; padding: 8px 4px 24px; }
  .page { min-height: 0; }
  .ph { padding: 18px 16px 0; } .body { padding: 14px 16px 0; } .pf { margin: 10px 16px 0; }
  .ph h1 { font-size: 24px; } .step .t { font-size: 21px; } .legend .row { font-size: 18px; } .box { font-size: 17px; }
  .two, .cards, .toc, ul.checks { grid-template-columns: 1fr; }
}
@media print {
  @page { size: A4; margin: 0; }
  body { background: #fff; padding: 0; }
  .page { margin: 0; border-radius: 0; border: none; box-shadow: none; width: 210mm; height: 297mm; min-height: 0; break-after: page; }
  .page:last-child { break-after: auto; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
"""

ROLES = {
    'unit': {'title': 'ユニットのマニュアル', 'short': 'ユニット', 'icon': '🍊', 'acc': '#0a84ff', 'acc2': '#0a84ff'},
    'nurse': {'title': '看護師のマニュアル', 'short': '看護師', 'icon': '🩺', 'acc': '#ff1f5a', 'acc2': '#ff1f5a'},
    'care': {'title': 'ケアマネジャーのマニュアル', 'short': 'ケアマネジャー', 'icon': '🗂', 'acc': '#9b4dff', 'acc2': '#7a2bff'},
}


# 見出しの先頭の絵文字はとる（落ち着いた見た目にするため。本文の中の絵文字は、ボタンの絵と同じなので残す）
plain = lambda t: re.sub(r'\s+', ' ', re.sub('[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]+\s*', '', t)).strip(' ・')


def render(role, pages):
    r = ROLES[role]
    total = len(pages)
    out = []
    no = 0
    for i, (title, body, numbered) in enumerate(pages):
        if numbered:
            no += 1
        label = f'STEP {no:02d}' if numbered else 'はじめに'
        out.append(f'''<section class="page" id="p{i + 1}">
  <header class="ph"><div class="meta"><span>{label}</span><span class="role">介護日記　{r["title"]}</span></div><h1>{plain(title)}</h1></header>
  <div class="body">{body}</div>
  <footer class="pf"><span>介護日記　{r["title"]}</span><span>{i + 1} / {total}</span></footer>
</section>''')
    return f'''<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>介護日記 {r["title"]}</title>
<style>{CSS}</style>
</head>
<body>
{chr(10).join(out)}
</body></html>
'''


def toc_page(role, intro, items, safe):
    r = ROLES[role]
    links = ''.join(f'<a href="#p{p}"><span class="k">{p}</span>{plain(t)}</a>' for t, p in items)
    return (
        'このマニュアルの中身',
        f'''<div class="hero"><h2>{r["title"]}</h2><p>{intro}</p></div>
        <div class="toc">{links}</div>
        <div class="box ok"><span class="tag">安心してください</span><ul class="checks">{"".join(f"<li>{s}</li>" for s in safe)}</ul></div>''',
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
    return ('💬 ご意見ボックス ①　見る・賛成と反対', f'''
    <p class="big">アプリの <b>困りごと・希望・要望</b> を、全ユニットで出し合う場所です。ホームの <b>💬 ご意見ボックス</b> から開きます。</p>
    {img('fb-list', 390)}
    {legend('<b>状態</b>ごとの数。押すと、その状態だけ', '<b>種類</b>：😣 困りごと・🙏 希望・💡 要望', '<b>👍 賛成・👎 反対</b>：もう一度押すと取り消し', '<b>💬</b>：話し合い（コメント）を開く', '<b>✏️ 書く</b>：新しいご意見', '<b>🖨 印刷</b>：今出ている一覧を A4 の紙に（リーダー会議の資料。話し合いと会議メモの欄つき）')}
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
    <div class="box ok" style="margin-top:8px"><span class="tag">さいごに</span><b>わからないときは、聞いてください。</b>聞くのは、はずかしいことではありません。</div>''', False)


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
        ('パスワードを忘れた', 'ケアマネジャーに言ってください。「アカウント」でリセットして、仮のパスワードを教えてくれます。'),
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
    {img('u-new2', 420)}
    {legend('<b>内容</b>：いつ・だれが・何があって・どうしたか', '<b>記入者</b>：あなたの名前（例：介護 田中）', '<b>⭐ 重要</b>：みんなに必ず知ってほしいこと（申し送り）', '<b>💾 保存する</b>：押さないと残りません')}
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
    P.append(('⚙️ 管理　利用者の登録・退所', f'''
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
    P.append(('🩺 看護師ページ ①　記入者（自分の名前）をえらぶ', f'''
    <p class="big">ホームの「🩺 看護師ページ」を開くと、<b>毎回はじめに</b> この窓が出ます。チェックリストやメモに「だれがしたか」を残すためです。</p>
    {img('n-author', 330)}
    {legend('<b>前と同じ人なら</b>：「はい、〇〇 です」を押すだけ', '<b>ちがう人なら</b>：下の名前のボタンからえらぶ。ないときは名前を書く', '<b>この名前にする</b>：次からは名前のボタンが出るので、押すだけになります')}
    {careful('名前をえらぶまで、ほかのボタンは押せません。<b>ほかの人の名前のまま</b>書かないでください。ホームからもどったときも、もう一度えらびます。とちゅうで変えるときは、上の <b>記入者</b> のボタン。')}
    ''', True))
    P.append(('🩺 看護師ページ ②　チェックリスト', f'''
    <p class="big">ホームの「🩺 看護師ページ」。<b>まだの作業が上</b>、時間をすぎた作業は赤く出ます。使い終わったら、右上の「ログアウト」。</p>
    {img('n-check', 520)}
    {legend('<b>メニュー</b>：チェックリスト・メモ・履歴', '<b>記入者</b>：今の記入者。押すと変えられます（①）', '<b>ユニット・分類</b>でしぼる（数字＝まだの数）。ならべ方も変えられます', '<b>1つの作業</b>：だれの・何を・いつ', '<b>＋ 作業を追加</b>')}''', True))
    P.append(('🩺 看護師ページ ③　おわったら ○ を押す', f'''
    {img('n-card', 230)}
    {legend('<b>○（まだ）</b>：やったら1回押す → ✓ と時刻・名前が出ます', '<b>くわしく</b>：写真・直す・終える')}
    {step(1, '取り消すときは ✓ を <b>2回</b> 押します', '1回目で「もう一度で取消」と出ます。')}
    {tip('<b>次の日</b>は全部 ○ にもどります（作業そのものは残ります）。')}''', True))
    P.append(('🩺 看護師ページ ④　くわしく（写真・直す・終える）', f'''
    {img('n-edit', 560)}
    {legend('<b>今日の分をおわりにする</b>（○を押すのと同じ）', '<b>内容や時間を直す</b>', '<b>この方に作業を追加</b>', '<b>写真</b>：カメラでとる・何枚もえらぶ。前の写真とくらべられます', '<b>治った・中止</b>：2回押すと履歴へ（消えません。写真も残ります）')}''', True))
    P.append(('🩺 看護師ページ ⑤　作業を追加する', f'''
    {two(img('n-add', 760), legend('<b>だれの作業か</b>（ユニット → 利用者）', '<b>種類</b>：処置・薬・排便・その他（ふやせます）', '<b>内容</b>（写真もつけられます）', '<b>いつするか</b>：朝・昼・夕・就寝前・時間をきめる', '<b>いつまで</b>：毎日・今日だけ・3日間・1週間', '<b>保存する</b>'))}
    {tip('<b>1日3回</b>の薬は、朝・昼・夕の3つをえらびます。<b>決まった日だけ</b>の処置は「今日だけ」。期間がおわると自動で履歴へ移ります。')}''', True))
    P.append(('🩺 看護師ページ ⑥　メモ・履歴', f'''
    {two(cap(img('n-memo', 520), 'メモ'), cap(img('n-history', 520), '履歴'))}
    {legend('<b>ユニット</b>でしぼる', '<b>前のメモを見る</b>：その方の全部')}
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
    <p class="big">ホームの「ケアマネジャーのページ」。<b>ケアマネジャーだけ</b> 開けます。左のメニューで画面を切りかえます（スマホでは下）。</p>
    {img('k-tabs', 430)}
    {legend('<b>月次報告</b>：毎月・毎年度の報告', '<b>ご意見</b>：ご意見ボックスの状態を変える', '<b>退所者</b>：退所した方の記録', '<b>移動</b>：入所中の方を別のユニットへ', '<b>削除記録</b>：ユニットで消された記録', '<b>アカウント</b>：名前・パスワードのリセット', '<b>設定</b>：保存期間・夜勤のペア')}''', True))
    P.append(('📄 月次報告 ①　一覧', f'''
    {img('k-reports', 400)}
    {legend('<b>どちらの報告か</b>：月次報告・年度報告', '<b>年と月</b>をえらぶ（「未読」はまだ開いていない報告）', '<b>作り直す</b>：前の版も残ります', '<b>開いて印刷</b>：A4の紙のように見る・印刷', '<b>PDF</b>：PDFのファイル')}
    {tip('数字のカードを押すと、下のグラフがその数字に変わります（どのユニットが多いか）。')}
    {ok('<b>毎月1日</b>に前の月の分を自動で作ります。<b>年度報告</b>（4月〜3月）は4月1日。サーバーが止まっていた月も、起動したときに作ります。')}''', True))
    P.append(('📄 月次報告 ②　開く・印刷', f'''
    {img('k-reportview', 600)}
    <p class="big">A4の紙のように出ます。上の <b>🖨 印刷する</b>・<b>⬇ PDF</b>・<b>✕ 閉じる</b>。</p>
    {tip('中身は <b>数だけ</b>（記録・重要・ヒヤリハット・事故・受診・写真・退所）。看護師ページのデータは入りません。')}''', True))
    P.append(('🚪 退所者', f'''
    {two(cap(img('k-archive', 520), '一覧：開く'), cap(img('k-person', 520), '1人の画面'))}
    {legend('<b>再入所</b>：空いている枠へ、記録ごと もどす', '<b>すべて削除</b>（2回）：保存期間がすぎてから', '<b>記録・看護の記録・写真</b>をタブで見る')}
    {careful('<b>保存期間</b>（退所から5年。2年より短くできない）がすぎるまでは、すべて削除・写真の削除は 🔒 でできません。')}''', True))
    P.append(('🔀 ユニット移動・🗑 削除記録', f'''
    {two(cap(img('k-move', 500), '🔀 移動'), cap(img('k-deleted', 500), '🗑 削除記録'))}
    {legend('<b>移動</b>：入所中の方を、記録ごと別のユニットへ（自動でバックアップ）', '<b>削除記録</b>：ユニットで消された記録（見るだけ）。修正の記録も見られます')}''', True))
    P.append(('⚙️ 設定 ①　保存期間', f'''
    {img('k-retention', 470)}
    {legend('<b>年数</b>をえらぶ（はじめは5年。2年より短くできない）', '<b>保存</b>：2回押して決まる。下に「変えた記録」が残ります')}
    {careful('年数を変える前に、<b>市町村の条例</b> の年数をたしかめてください。')}''', True))
    P.append(('⚙️ 設定 ②　夜勤のペア', f'''
    {img('k-pairs', 600)}
    {legend('<b>ペアにしたいユニットを2つ</b>押す', '<b>ペアを保存する</b>：2回押して決まる')}
    {tip('ユニットのアカウントが見られるのは、<b>自分のユニットとペアのユニットだけ</b>。はじめは モモ↔うめ・かき↔びわ・なし↔ゆず・みかん↔りんご。')}''', True))
    P.append(('💬 ご意見の状態を変える', f'''
    {img('k-feedback', 560)}
    {legend('<b>状態</b>：受付 → 検討中 → 承認 → 対応中 → 完了、または 却下', '<b>ひとこと</b>（却下のときは理由が必要）。話し合いにも出ます', '<b>この状態にする</b>', '<b>非表示</b>：ルールに合わない投稿（消えずに残り、もどせます）')}''', True))
    P.append(('🔑 アカウントの管理（パスワードを忘れたとき）', f'''
    <p class="big">ケアマネジャーのページの「アカウント」。全員の名前と、パスワードの状態が出ます。</p>
    {img('k-accounts', 290)}
    {legend('<b>名前を保存</b>：名前を書きかえたとき', '<b>パスワードをリセット</b>：2回押す。その人は全部の端末でログアウトします', '<b>仮のパスワード</b>（6けたの数字）：本人に口で伝える。本人は次のログインで、自分のパスワードを決めます')}
    {careful('仮のパスワードを紙に書いて置かないでください。伝えたら「伝えたので閉じる」を押します。')}
    {tip('<b>ケアマネジャーが自分のパスワードを忘れたとき</b>：サーバーのパソコンで <b>reset-password.bat</b> をダブルクリック → ID に care → y。出てきた仮のパスワードでログインします。サーバーのパソコンは Windows のパスワードで鍵をかけておきます。')}''', True))
    P.append(p_help('care'))
    P.append(p_fb1())
    P.append(p_fb2())
    P.append(perm_table(''))
    P.append(p_trouble([('自分のパスワードを忘れた（ケアマネジャー）', 'サーバーのパソコンで reset-password.bat をダブルクリック。こまったときの紙にも書いてあります。'), ('退所者を消せない（🔒）', '保存期間の中です。⚙️ 設定の年数と、退所日をたしかめてください。'), ('月次報告ができていない', '「作り直す」で、その月をえらんで作れます。')]))
    P.append(p_rules())
    items = [(t, i + 1) for i, (t, _, n) in enumerate(P[1:], start=1) if n]
    P[0] = toc_page('care', '全部のユニットの記録・退所者・月次報告・夜勤のペア・ご意見ボックスを まとめて見るためのマニュアルです。', items, [
        '退所者の記録は、保存期間がすぎるまで消せません。', 'ユニットで消された記録も、削除記録で見られます。', '月次報告は自動。作り直しても前の版が残ります。', '記録は施設の中のパソコンだけ。インターネットには出ません。'])
    return P


async def make_pdfs(files, url):
    """PDF は、デモのサーバーから開いて作る（BIZ UDPゴシックの字を /fonts/ から読むため）。
    url がないときは、ファイルを直接開く（字はパソコンにある字になる）"""
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for f in files:
            c = await br.new_context()
            p = await c.new_page()
            if url:
                who = 'kaki' if 'unit' in f.name else 'care'
                await p.goto(url + '/login.html')
                r = await p.request.post(url + '/api/login', data={'id': who, 'password': f'Demo-{who}-2027'})
                assert r.ok, 'login ' + who
                await p.goto(f'{url}/docs/{f.name}')
            else:
                await p.goto(f.as_uri())
            await p.evaluate('document.fonts.ready')
            await p.wait_for_timeout(800)
            await p.emulate_media(media='print')
            over = await p.evaluate("""[...document.querySelectorAll('.page')].map((pg, i) => [i + 1, Math.round(pg.querySelector('.pf').getBoundingClientRect().bottom - pg.getBoundingClientRect().bottom)]).filter((x) => x[1] > 0)""")
            if over:
                print('  ⚠ はみ出し（ページ, px）:', f.name, over)
            await p.pdf(path=str(f.with_suffix('.pdf')), format='A4', print_background=True, margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'})
            print('  PDF', f.with_suffix('.pdf').name)
            await c.close()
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
        url = next((a for a in sys.argv[1:] if a.startswith('http')), '').rstrip('/')
        asyncio.run(make_pdfs(files, url))


main()
