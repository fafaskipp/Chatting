#!/usr/bin/env python3
# アップデートのお知らせ（A4 1枚）を3種類作る — 開発用
#   python3 tools/manual/flyers.py   → docs/oshirase-unit-ja.pdf / oshirase-nurse-ja.pdf / oshirase-care-ja.pdf
# ・やさしい日本語。漢字には、はじめて出たところにだけ ふりがなをつける
# ・くわしいことは、アプリの「📖 マニュアル」と「❓」にある、と書く
# ・写真は入れない（番号つきの写真は、この紙だけでは意味がわからないため）
import asyncio
import base64
import io
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(__file__).parent / 'shots'
DOCS = ROOT / 'docs'
FONTS = (ROOT / 'public' / 'fonts').as_uri()
DATE = '2026年12月'

# ふりがな（はじめて出たところだけ）。長いことばから先にあてる
YOMI = {
    '介護日記': 'かいごにっき', '入居者': 'にゅうきょしゃ', '利用者': 'りようしゃ', '記録': 'きろく', '夜勤': 'やきん', '予定': 'よてい',
    '管理': 'かんり', '画面': 'がめん', '自分': 'じぶん', '名前': 'なまえ', '新': 'あたら', '押': 'お', '書': 'か', '見': 'み',
    '消': 'け', '直': 'なお', '変': 'か', '決': 'き', '仮': 'かり', '数字': 'すうじ', '作業': 'さぎょう', '写真': 'しゃしん', '時間': 'じかん',
    '取': 'と', '消し': 'けし', '看護師': 'かんごし', '全部': 'ぜんぶ', '開': 'ひら', '印刷': 'いんさつ', '状態': 'じょうたい', '理由': 'りゆう',
    '月次報告': 'げつじほうこく', '年度': 'ねんど', '退所': 'たいしょ', '再入所': 'さいにゅうしょ', '移動': 'いどう', '削除': 'さくじょ', '設定': 'せってい',
    '保存期間': 'ほぞんきかん', '保存': 'ほぞん', '承認': 'しょうにん', '検討中': 'けんとうちゅう', '対応中': 'たいおうちゅう', '完了': 'かんりょう', '却下': 'きゃっか',
    '受付': 'うけつけ', '非表示': 'ひひょうじ', '会議': 'かいぎ', '困': 'こま', '希望': 'きぼう', '要望': 'ようぼう', '賛成': 'さんせい', '反対': 'はんたい',
    '忘': 'わす', '回': 'かい', '前': 'まえ', '内容': 'ないよう', '種類': 'しゅるい', '重要': 'じゅうよう', '事故': 'じこ', '別々': 'べつべつ', '今日': 'きょう',
    '治': 'なお', '中止': 'ちゅうし', '履歴': 'りれき', '追加': 'ついか', '方': 'かた', '分': 'ぶん', '毎月': 'まいつき', '自動': 'じどう',
    '人': 'ひと', '口': 'くち', '伝': 'つた', '紙': 'かみ', '置': 'お', '使': 'つか', '本人': 'ほんにん', '端末': 'たんまつ', '鍵': 'かぎ',
    '全員': 'ぜんいん', '左': 'ひだり', '下': 'した', '上': 'うえ', '赤': 'あか', '一覧': 'いちらん', '数': 'かず', '他': 'ほか', '大事': 'だいじ',
}
_KEYS = sorted(YOMI, key=len, reverse=True)
_PAT = re.compile('|'.join(map(re.escape, _KEYS)))


def furi(html):
    """タグの外の文字だけに、はじめて出た漢字のふりがなをつける"""
    seen = set()

    def text(t):
        def rep(m):
            w = m.group(0)
            if w in seen:
                return w
            seen.add(w)
            return f'<ruby>{w}<rt>{YOMI[w]}</rt></ruby>'
        return _PAT.sub(rep, t)

    parts = re.split(r'(<[^>]+>)', html)
    return ''.join(p if p.startswith('<') else text(p) for p in parts)


def img(name, h):
    im = Image.open(SHOTS / f'{name}.png').convert('RGB')
    if im.width > 1400:
        im = im.resize((1400, round(im.height * 1400 / im.width)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=84, optimize=True)
    return f'<img class="shot" style="max-height:{h}mm" src="data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode()}" alt="">'


CSS = f'''
@font-face {{ font-family: "BIZ UDPGothic Kaigo"; font-weight: 400; src: url({FONTS}/biz-udpgothic-jp-400.woff2) format("woff2"); }}
@font-face {{ font-family: "BIZ UDPGothic Kaigo"; font-weight: 700; src: url({FONTS}/biz-udpgothic-jp-700.woff2) format("woff2"); }}
@page {{ size: A4; margin: 0; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; color: #1b2430; font-family: "BIZ UDPGothic Kaigo", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif; background: #eef1f5; }}
.page {{ width: 210mm; height: 297mm; margin: 0 auto; background: #fff; padding: 5mm 11mm 3.5mm; display: flex; flex-direction: column; gap: 1.5mm; overflow: hidden; }}
ruby rt {{ font-size: 40%; font-weight: 400; color: #445; line-height: 1; }}
ruby {{ line-height: 1; }}
.top {{ display: flex; justify-content: space-between; align-items: baseline; font-size: 10pt; font-weight: 700; color: #1f5fd1; letter-spacing: .08em; }}
.top span:last-child {{ color: #556070; font-weight: 400; letter-spacing: 0; }}
h1 {{ margin: 0; font-size: 19pt; line-height: 1.3; padding-bottom: 1.6mm; border-bottom: 1px solid #d8dee6; position: relative; }}
h1::after {{ content: ""; position: absolute; left: 0; bottom: -2px; width: 18mm; height: 3px; background: #1f5fd1; }}
h1 small {{ display: block; font-size: 12.5pt; font-weight: 400; color: #556070; }}
h2 {{ margin: 0 0 1.2mm; font-size: 12.5pt; display: flex; align-items: center; gap: 2.5mm; }}
h2 .no {{ width: 7.5mm; height: 7.5mm; border-radius: 50%; background: #1f5fd1; color: #fff; display: grid; place-items: center; font-size: 11pt; flex: none; }}
.new {{ display: grid; grid-template-columns: 1fr 1fr; gap: 1.5mm 4mm; }}
.new .c {{ border: 1px solid #d8dee6; border-radius: 2.5mm; padding: 1.1mm 3mm; font-size: 10pt; line-height: 1.42; }}
.new .c b.h {{ display: block; font-size: 11.5pt; margin-bottom: .6mm; }}
.new .c .tag {{ display: inline-block; font-size: 8pt; font-weight: 700; color: #fff; background: #1f5fd1; border-radius: 1.5mm; padding: 0 1.6mm; margin-right: 1.5mm; vertical-align: 1px; }}
.row {{ display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; align-items: start; }}
.menu {{ width: 100%; border-collapse: collapse; font-size: 9.5pt; }}
.menu td {{ padding: .4mm 1.5mm; border-bottom: 1px solid #e3e8ef; vertical-align: top; line-height: 1.45; }}
.menu td:first-child {{ font-weight: 700; width: 30%; }}
.shot {{ display: block; max-width: 100%; height: auto; border: 1px solid #c4ccd7; border-radius: 2mm; margin: 0 auto; }}
.rules {{ background: #fdf1f1; border-left: 4px solid #c62828; border-radius: 2mm; padding: 1.3mm 4mm; font-size: 9.5pt; line-height: 1.42; }}
.rules b.h {{ color: #c62828; display: block; font-size: 11pt; margin-bottom: .5mm; }}
.rules ul {{ margin: 0; padding-left: 4.5mm; }}
.help {{ }}
.hows {{ display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 1.8mm 3mm; }}
.how {{ border: 1px solid #d8dee6; border-radius: 2.5mm; padding: 1.1mm 3mm; font-size: 10pt; line-height: 1.42; }}
.how b.h {{ display: block; font-size: 11pt; margin-bottom: .4mm; }}
.how ol {{ margin: 0; padding-left: 5mm; }}
.more {{ display: flex; gap: 4mm; align-items: center; background: #eef3fc; border-left: 4px solid #1f5fd1; border-radius: 2mm; padding: 1.6mm 4mm; font-size: 10pt; line-height: 1.45; }}
.more .big {{ font-size: 22pt; line-height: 1; }}
.hero {{ border: 2px solid #1f5fd1; border-radius: 3mm; padding: 2.2mm 4.5mm 2.6mm; background: #f5f8fe; }}
.hero .kick {{ display: inline-block; font-size: 9pt; font-weight: 700; color: #fff; background: #c62828; border-radius: 1.5mm; padding: .3mm 2mm; letter-spacing: .05em; }}
.hero h2 {{ font-size: 16pt; margin: 1mm 0 .6mm; display: block; }}
.hero .lead {{ font-size: 10.5pt; line-height: 1.45; margin: 0 0 1.2mm; }}
.hero .pts {{ display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 2mm; margin-bottom: 1.4mm; }}
.hero .pt {{ background: #fff; border: 1px solid #d3ddf0; border-radius: 2.5mm; padding: 1mm 2.4mm; font-size: 9.5pt; line-height: 1.38; }}
.hero .pt b {{ display: block; font-size: 11pt; margin-bottom: .4mm; }}
.flow {{ display: flex; align-items: stretch; gap: 1.2mm; font-size: 9.5pt; line-height: 1.35; }}
.flow .st {{ flex: 1; background: #fff; border: 1px solid #d3ddf0; border-radius: 2mm; padding: 1mm 1.8mm; }}
.flow .st b {{ display: block; color: #1f5fd1; font-size: 10pt; }}
.flow .ar {{ align-self: center; color: #1f5fd1; font-weight: 700; }}
footer {{ display: flex; justify-content: space-between; font-size: 8.5pt; color: #556070; border-top: 1px solid #d8dee6; padding-top: 1.5mm; }}
@media screen {{ .page {{ margin: 10px auto; box-shadow: 0 1px 4px rgba(0,0,0,.15); }} }}
'''


def card(tag, head, body):
    t = f'<span class="tag">{tag}</span>' if tag else ''
    return f'<div class="c"><b class="h">{t}{head}</b>{body}</div>'


def menu(rows):
    half = (len(rows) + 1) // 2
    t = lambda rs: '<table class="menu">' + ''.join(f'<tr><td>{a}</td><td>{b}</td></tr>' for a, b in rs) + '</table>'
    return f'<div class="row">{t(rows[:half])}{t(rows[half:])}</div>'


def steps(title, items):
    return f'<div class="how"><b class="h">{title}</b><ol>' + ''.join(f'<li>{x}</li>' for x in items) + '</ol></div>'


FLOW = [('① 書く', '困りごと・希望'), ('② みんなで', '👍 👎・コメント'), ('③ 検討中', 'ケアマネが読む'),
        ('④ リーダー会議', '承認 か 却下'), ('⑤ 完了', 'アプリが新しくなる')]


def hero(lead, pts):
    flow = '<span class="ar">›</span>'.join(f'<div class="st"><b>{a}</b>{b}</div>' for a, b in FLOW)
    return f'''<section class="hero"><span class="kick">いちばん大事なお知らせ</span>
  <h2>💬 ご意見ボックス ができました</h2><p class="lead">{lead}</p>
  <div class="pts">{''.join(f'<div class="pt"><b>{a}</b>{b}</div>' for a, b in pts)}</div>
  <div class="flow">{flow}</div></section>'''


def page(who, sub, hero_html, news, menu_title, menu_rows, shot, rules, hows=()):
    body = f'''<div class="page">
  <h1>{who}<small>介護日記 アップデートのお知らせ（{DATE}）：{sub}</small></h1>
  {hero_html}
  <section><h2><span class="no">1</span>ほかに新しくなったこと</h2><div class="new">{''.join(card(*n) for n in news)}</div></section>
  <section><h2><span class="no">2</span>{menu_title}</h2>{menu(menu_rows)}</section>
  <section><h2><span class="no">3</span>よく使う手順</h2><div class="hows">{''.join(steps(*h) for h in hows)}</div></section>
  <div class="rules"><b class="h">大事なこと</b><ul>{''.join(f'<li>{r}</li>' for r in rules)}</ul></div>
  <div class="more"><span class="big">📖</span><div><b>わからないときは</b>：ホームのいちばん下の「📖 マニュアル」（写真つき・印刷もできます）か、画面の上の「❓ 使い方」（光るボタンを押してためせます。記録は残りません）を見てください。</div></div>
  <footer style="margin-top:auto"><span>介護日記（8ユニット版）　{who}</span><span>{DATE}</span></footer>
</div>'''
    return f'<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>アップデートのお知らせ {who}</title><style>{CSS}</style></head><body>{furi(body)}</body></html>'


FBHOW = ('ご意見を書く', ['ホームの「💬 ご意見ボックス」', '右下の「✏️ 書く」', '種類をえらんで、題名を書く', '「📮 送る」'])

# 3人に共通のこと：わからないときの助け
MANUAL = ('全員', '📖 マニュアル', 'ホームのいちばん下。写真つきで、ぜんぶの使い方がのっています。「⬇ PDF・印刷」で紙にもできます。')
GUIDE = ('全員', '❓ 使い方ガイド', '画面の上の「❓」（使い方）を押すと、その画面の使い方が出ます。光るボタンを押してためせます（記録は残りません）。')

LOGIN = ('全員', 'はじめてのログイン', 'はじめのパスワードで入ると、新しいパスワードを決める画面が出ます。')
FB = ('全員', '💬 ご意見ボックス', 'アプリの困りごと・希望・要望を書けます。書いた人の名前は出ず、ユニットの名前だけ出ます。')
SPLIT = ('全員', 'ヒヤリハットと事故', '2つのボタンが別々になりました。数も別々に出ます。')

STAFF_LEAD = 'このアプリは、みなさんの声で よくしていきます。8つのユニット すべての声を 聞かせてください。「ここが使いにくい」「こんな機能がほしい」を、ぜひ書いてください。'
STAFF_PTS = [
    ('名前は出ません', '出るのは ユニットの名前だけ。安心して書けます。'),
    ('どのユニットの声も大事', '👍 の数は参考です。1つのユニットの声でも、大事な意見は 会議で話し合います。'),
    ('返事が見えます', '状態が変わると ご意見の中に出るので、声が とどいたと わかります。'),
]


def unit():
    news = [
        LOGIN,
        ('', '🌙 夜勤のペア', '開けるのは 自分のユニットと夜勤のペアだけ。ペアでは 見る・書く・自分の記録を直す ができます。'),
        ('', '✏️ 直した記録・🗑 消した記録', '直すと「修正 N回」が出て、前の内容も見られます。消した記録はゴミ箱に30日。'),
        SPLIT,
    ]
    rows = [
        ('📅 日付', '今日・昨日・1週間…の記録。いちばん下に 夜勤のペアのボタン。'),
        ('👤 利用者', '名前を押すと、その人の記録だけ出ます。'),
        ('🗓 予定', 'カレンダー。「＋ 予定を入れる」で追加します。'),
        ('📝 評価・📊 まとめ', '1か月のヒヤリハット・事故・重要の数とグラフ。'),
        ('⚙️ 管理', '利用者の登録・退所（ユニットの名前とペアは変えられません）。'),
        ('🗑 ゴミ箱', '消した記録を「元に戻す」でもどせます（30日まで）。'),
        ('💬 ご意見ボックス', 'ホームのいちばん下。書く・👍 👎・コメント。'),
    ]
    hows = [
        ('記録を書く', ['「＋ 記録を書く」', 'だれの記録か・種類を押す', '内容と自分の名前（大事なら ⭐ 重要）', '「💾 保存する」']),
        ('まちがえたとき', ['記録の「✏️ 直す」', '書きなおして「💾 保存する」', '消す：「🗑 消す」→ ゴミ箱へ', 'ゴミ箱の「元に戻す」でもどる']),
        FBHOW,
    ]
    rules = ['ご意見ボックスに、入居者さんの名前は書かないでください。', 'パスワードを忘れたら、ケアマネジャーへ（6けたの仮のパスワードをもらえます）。', 'ペアのユニットに書いたら、口でも伝えましょう。']
    return page('ユニットのみなさんへ', 'ご意見ボックスが できました', hero(STAFF_LEAD, STAFF_PTS), news, 'メニューの見かた', rows, '', rules, hows)


def nurse():
    news = [
        ('看護師', '🩺 新しい看護師ページ', '左にメニュー（スマホは下）：チェックリスト・メモ・履歴。開くたびに 記入者をえらびます。右上に「ログアウト」。'),
        ('看護師', '✅ チェックリスト', 'まだの作業が 上。時間をすぎた作業は 赤。やったら ○ を押す。取り消しは ✓ を2回。'),
        ('看護師', '📷 くわしく', '今日の分をおわりにする・内容や時間を直す・作業を追加・写真（何枚も。前の写真とくらべられる）・治った／中止。'),
        ('全員', '👀 ユニットの記録', '全部のユニットを見る・書く ことができます。直せるのは自分の分だけ。消すことはできません。'),
    ]
    rows = [
        ('✅ チェックリスト', '今日の作業。まだの作業が上。ユニット・種類でしぼれます。数字は まだの数。'),
        ('＋ 作業を追加', 'だれ → 種類 → 内容 → いつ（朝・昼・夕・時間）→ いつまで（毎日・今日だけ・3日・1週間）。'),
        ('📝 メモ', '利用者ごとのメモ。「前のメモを見る」で、その人の全部。'),
        ('📜 履歴', '終わった作業と、その写真。'),
        ('🏠 ホーム', '全部のユニットの記録・この1週間の大事なこと・📖 マニュアル。'),
        ('💬 ご意見ボックス', 'ホームのいちばん下。書く・👍 👎・コメント。'),
    ]
    hows = [
        ('作業をおえる', ['記入者（自分の名前）をえらぶ', 'やった作業の ○ を押す → ✓', 'まちがえたら ✓ を2回押す']),
        ('処置を終える', ['作業の「くわしく」', '「治った」か「中止」を2回押す', '履歴に移る（写真も残る）']),
        FBHOW,
    ]
    rules = ['看護師ページの内容は、看護師だけが見られます。', '看護師ページを開くたびに、記入者（自分の名前）をえらびます。終わったら、右上の「ログアウト」を押します。', 'パスワードを忘れたら、ケアマネジャーに言ってください。']
    return page('看護師のみなさんへ', 'ご意見ボックスと 新しい看護師ページ', hero(STAFF_LEAD, STAFF_PTS), news, 'メニューの見かた', rows, '', rules, hows)


def care():
    news = [
        ('ケアマネ', '🗂 新しいケアマネジャーのページ', '左にメニュー（スマホは下）、右上に「ログアウト」。月次報告は数字を押すとグラフが変わります。'),
        ('ケアマネ', '🔑 アカウント', '全員の名前を変える・パスワードをリセットする（6けたの仮のパスワード）。'),
        ('ケアマネ', '⚙️ 設定', '退所した方の記録の保存期間（はじめは5年）と夜勤のペア。'),
        ('ケアマネ', '🗑 削除記録', 'ユニットで消された記録と修正の記録を見られます。'),
    ]
    rows = [
        ('📄 月次報告', '月次・年度 → 年と月 → 「開いて印刷」か「PDF」。毎月1日に自動で作ります。'),
        ('💬 ご意見', 'ご意見を開いて、状態を変える・コメント・非表示。「🖨 印刷」でリーダー会議の紙。'),
        ('🚪 退所者', '記録と写真を見る・再入所。すべて削除は保存期間のあと。'),
        ('🔀 移動', '入所中の方を、記録ごと別のユニットへ。'),
        ('🗑 削除記録', 'ユニットで消された記録と、修正の記録（見るだけ）。'),
        ('🔑 アカウント', '全員の名前を変える・パスワードをリセットする。'),
        ('⚙️ 設定', '保存期間（はじめは5年）・夜勤のペア。どちらも2回押して保存。'),
    ]
    hows = [
        ('パスワードを忘れた人がいたら', ['「アカウント」を開く', '「パスワードをリセット」を2回', '6けたの数字を本人に口で伝える', '「伝えたので閉じる」']),
        ('ご意見をリーダー会議に出す', ['「ご意見」で「検討中」にする', '「🖨 印刷」で紙にする', '会議で話し合う', '「承認」か「却下」（理由）']),
        ('月次報告を印刷する', ['「月次報告」を開く', '月次か年度をえらぶ', '年と月をえらぶ', '「開いて印刷」']),
    ]
    rules = ['仮のパスワードは、本人に口で伝えます。紙に書いて置かないでください。', '自分のパスワードを忘れたら、サーバーのパソコンで reset-password.bat をダブルクリックします。', 'サーバーのパソコンは、Windowsのパスワードで鍵をかけておきます。']
    lead = 'ご意見ボックスは、8つのユニット すべての声を アプリづくりにつなぐ しくみです。いちばん大事な役目は、ケアマネジャーが その声に 返事をすることです。'
    pts = [
        ('状態を変えるのは ケアマネだけ', '「ご意見」タブで 状態を変えると、ご意見の中に出て、書いた人に とどきます。'),
        ('却下にも 理由を', '却下するときは 理由が必要です。理由がわかれば、また書いてもらえます。'),
        ('🖨 会議の紙', '「🖨 印刷」で、票の数・話し合い・会議メモの欄がついた リーダー会議の紙ができます。'),
    ]
    return page('ケアマネジャーのみなさんへ', 'ご意見ボックスが できました', hero(lead, pts), news, 'メニューの見かた', rows, '', rules, hows)


async def make(files):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        p = await br.new_page()
        for f in files:
            await p.goto(f.as_uri())
            await p.evaluate('document.fonts.ready')
            await p.wait_for_timeout(500)
            await p.emulate_media(media='print')
            over = await p.evaluate("(() => { const pg = document.querySelector('.page'); return pg.scrollHeight - pg.clientHeight; })()")
            if over > 1:
                print(f'  ⚠ はみ出し {f.name}: {over}px')
            await p.pdf(path=str(f.with_suffix('.pdf')), format='A4', print_background=True, margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'})
            print('  PDF', f.with_suffix('.pdf').name)
        await br.close()


def main():
    files = []
    for name, fn in [('unit', unit), ('nurse', nurse), ('care', care)]:
        f = DOCS / f'oshirase-{name}-ja.html'
        f.write_text(fn(), encoding='utf-8')
        files.append(f)
    asyncio.run(make(files))


main()
