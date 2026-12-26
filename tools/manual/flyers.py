#!/usr/bin/env python3
# アップデートのお知らせ（A4 1枚）を3種類作る — 開発用
#   python3 tools/manual/flyers.py   → docs/oshirase-unit-ja.pdf / oshirase-nurse-ja.pdf / oshirase-care-ja.pdf
# ・やさしい日本語。漢字には、はじめて出たところにだけ ふりがなをつける
# ・くわしいことは、アプリの「📖 マニュアル」と「❓」にある、と書く
# ・写真は tools/manual/shots/（capture.py でとったもの）を使う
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
.page {{ width: 210mm; height: 297mm; margin: 0 auto; background: #fff; padding: 11mm 12mm 8mm; display: flex; flex-direction: column; gap: 3.2mm; overflow: hidden; }}
ruby rt {{ font-size: 45%; font-weight: 400; color: #445; }}
.top {{ display: flex; justify-content: space-between; align-items: baseline; font-size: 10pt; font-weight: 700; color: #1f5fd1; letter-spacing: .08em; }}
.top span:last-child {{ color: #556070; font-weight: 400; letter-spacing: 0; }}
h1 {{ margin: 0; font-size: 23pt; line-height: 1.35; padding-bottom: 2.5mm; border-bottom: 1px solid #d8dee6; position: relative; }}
h1::after {{ content: ""; position: absolute; left: 0; bottom: -2px; width: 18mm; height: 3px; background: #1f5fd1; }}
h1 small {{ display: block; font-size: 12.5pt; font-weight: 400; color: #556070; }}
h2 {{ margin: 0 0 1.6mm; font-size: 13.5pt; display: flex; align-items: center; gap: 2.5mm; }}
h2 .no {{ width: 7.5mm; height: 7.5mm; border-radius: 50%; background: #1f5fd1; color: #fff; display: grid; place-items: center; font-size: 11pt; flex: none; }}
.new {{ display: grid; grid-template-columns: 1fr 1fr; gap: 2.2mm 4mm; }}
.new .c {{ border: 1px solid #d8dee6; border-radius: 2.5mm; padding: 2mm 3mm; font-size: 10.5pt; line-height: 1.5; }}
.new .c b.h {{ display: block; font-size: 11.5pt; margin-bottom: .6mm; }}
.new .c .tag {{ display: inline-block; font-size: 8pt; font-weight: 700; color: #fff; background: #1f5fd1; border-radius: 1.5mm; padding: 0 1.6mm; margin-right: 1.5mm; vertical-align: 1px; }}
.row {{ display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; align-items: start; }}
.menu {{ width: 100%; border-collapse: collapse; font-size: 10.5pt; }}
.menu td {{ padding: 1mm 2mm; border-bottom: 1px solid #e3e8ef; vertical-align: top; line-height: 1.45; }}
.menu td:first-child {{ white-space: nowrap; font-weight: 700; width: 1%; }}
.shot {{ display: block; max-width: 100%; height: auto; border: 1px solid #c4ccd7; border-radius: 2mm; margin: 0 auto; }}
.rules {{ background: #fdf1f1; border-left: 4px solid #c62828; border-radius: 2mm; padding: 2.2mm 4mm; font-size: 10.5pt; line-height: 1.55; }}
.rules b.h {{ color: #c62828; display: block; font-size: 11pt; margin-bottom: .5mm; }}
.rules ul {{ margin: 0; padding-left: 4.5mm; }}
.more {{ margin-top: auto; display: flex; gap: 4mm; align-items: center; background: #eef3fc; border-left: 4px solid #1f5fd1; border-radius: 2mm; padding: 2.5mm 4mm; font-size: 11pt; line-height: 1.5; }}
.more .big {{ font-size: 22pt; line-height: 1; }}
footer {{ display: flex; justify-content: space-between; font-size: 8.5pt; color: #556070; border-top: 1px solid #d8dee6; padding-top: 1.5mm; }}
@media screen {{ .page {{ margin: 10px auto; box-shadow: 0 1px 4px rgba(0,0,0,.15); }} }}
'''


def card(tag, head, body):
    t = f'<span class="tag">{tag}</span>' if tag else ''
    return f'<div class="c"><b class="h">{t}{head}</b>{body}</div>'


def menu(rows):
    return '<table class="menu">' + ''.join(f'<tr><td>{a}</td><td>{b}</td></tr>' for a, b in rows) + '</table>'


def page(who, sub, news, menu_title, menu_rows, shot, rules):
    body = f'''<div class="page">
  <div class="top"><span>アップデートのお知らせ</span><span>介護日記（8ユニット版）　{DATE}</span></div>
  <h1>{who}<small>{sub}</small></h1>
  <section><h2><span class="no">1</span>新しくなったこと</h2><div class="new">{''.join(card(*n) for n in news)}</div></section>
  <section><h2><span class="no">2</span>{menu_title}</h2><div class="row"><div>{menu(menu_rows)}</div><div>{shot}</div></div></section>
  <div class="rules"><b class="h">大事なこと</b><ul>{''.join(f'<li>{r}</li>' for r in rules)}</ul></div>
  <div class="more"><span class="big">📖</span><span>くわしいことは、アプリの <b>ホーム → 📖 マニュアル</b> を見てください。<br>画面の上の <b>❓</b> を押すと、その画面の使い方が出ます。わからないときは、聞いてください。</span></div>
  <footer><span>介護日記　{who}</span><span>この紙は 配布用です</span></footer>
</div>'''
    return f'<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>アップデートのお知らせ {who}</title><style>{CSS}</style></head><body>{furi(body)}</body></html>'


# 3人に共通のこと
LOGIN = ('全員', 'はじめてのログイン', 'はじめのパスワードでログインすると、新しいパスワードを決める画面が出ます。IDと同じパスワードは使えません。')
FB = ('全員', '💬 ご意見ボックス', 'アプリの困りごと・希望・要望を書けます。👍 賛成・👎 反対、コメントもできます。書いた人の名前は出ません。')
SPLIT = ('全員', 'ヒヤリハットと事故', '2つのボタンが別々になりました。評価・まとめ・月次報告の数も、別々に出ます。')


def unit():
    news = [
        LOGIN,
        ('', '🌙 夜勤のペア', '開けるのは、自分のユニットと、夜勤のペアのユニットだけです。ペアの記録は、見る・書く・自分が書いた記録を直す ことができます。消すことはできません。'),
        ('', '✏️ 修正の記録', '直した記録には「修正 N回」が出ます。押すと、前の内容が見られます。'),
        ('', '🗑 消した記録', 'ゴミ箱に30日あります。そのあとも記録は消えず、ケアマネジャーが見られます。'),
        SPLIT,
        FB,
    ]
    rows = [
        ('＋ 記録を書く', 'いつも ここから書きます'),
        ('📅 日付', '日ごとの記録。いちばん下に 夜勤のペアのボタン'),
        ('👤 利用者', 'その人の記録だけ'),
        ('🗓 予定', 'カレンダー'),
        ('📝 評価・📊 まとめ', '1か月の数とグラフ'),
        ('⚙️ 管理', '利用者の登録・退所（ユニットの名前は、もう変えられません）'),
        ('🗑 ゴミ箱', '消した記録をもどす'),
        ('🏠 ホーム', '📖 マニュアル・💬 ご意見ボックス'),
    ]
    rules = ['入居者さんの名前は、ご意見ボックスに書かないでください。', 'パスワードを忘れたら、ケアマネジャーに言ってください。6けたの仮のパスワードをもらえます。', 'ペアのユニットに書いたら、口でも伝えましょう。']
    return page('ユニットのみなさんへ', '夜勤のペア・修正の記録・ご意見ボックスが 新しくなりました', news, 'メニューの見かた', rows, img('u-home', 54), rules)


def nurse():
    news = [
        ('看護師', '🩺 新しい看護師ページ', '左にメニュー（スマホは下）：チェックリスト・メモ・履歴。字が 大きく、読みやすく なりました。'),
        ('看護師', '✅ チェックリスト', 'まだの作業が 上。時間をすぎた作業は 赤。やったら ○ を押す。取り消しは ✓ を2回。'),
        ('看護師', '📷 くわしく', '今日の分をおわりにする・内容や時間を直す・作業を追加・写真（何枚も。前の写真とくらべられる）・治った／中止。'),
        ('全員', '👀 ユニットの記録', '全部のユニットを見る・書く ことができます。直せるのは自分の分だけ。消すことはできません。'),
        LOGIN,
        FB,
    ]
    rows = [
        ('✅ チェックリスト', '今日の作業。ユニット・種類でしぼる'),
        ('＋ 作業を追加', 'だれ → 種類 → 内容 → いつ → いつまで'),
        ('くわしく', '写真・直す・終える'),
        ('治った・中止', '2回押すと 履歴へ（消えません）'),
        ('📝 メモ', '利用者ごとのメモ'),
        ('📜 履歴', '終わった作業と写真'),
        ('🏠 ホーム', 'ユニットの記録・📖 マニュアル・💬 ご意見'),
    ]
    rules = ['看護師ページの内容は、看護師だけが見られます。', '記入者（自分の名前）は、7時と20時に消えます。そのたびに えらびます。', 'パスワードを忘れたら、ケアマネジャーに言ってください。']
    return page('看護師のみなさんへ', '看護師ページが 新しい見た目に なりました', news, 'メニューの見かた', rows, img('n-check', 64), rules)


def care():
    news = [
        ('ケアマネ', '🗂 新しいケアマネジャーのページ', '左にメニュー（スマホは下）。月次報告は、数字のカードを押すと グラフが変わります。'),
        ('ケアマネ', '💬 ご意見の状態', '受付 → 検討中 → 承認 → 対応中 → 完了、または 却下（理由が必要）。🖨 印刷で、リーダー会議の紙が作れます。'),
        ('ケアマネ', '🔑 アカウント', '全員の名前を変える・パスワードをリセットする（6けたの仮のパスワード）。'),
        ('ケアマネ', '⚙️ 設定', '退所した方の記録の保存期間（はじめは5年）と、夜勤のペア。'),
        ('ケアマネ', '🗑 削除記録', 'ユニットで消された記録と、修正の記録を見られます（見るだけ）。'),
        LOGIN,
    ]
    rows = [
        ('📄 月次報告', '月・年度の報告。開いて印刷・PDF（毎月1日に自動）'),
        ('💬 ご意見', '状態を変える・非表示・🖨 印刷'),
        ('🚪 退所者', '記録を見る・再入所・すべて削除（保存期間のあと）'),
        ('🔀 移動', 'ユニットを移る（記録ごと）'),
        ('🗑 削除記録', '消された記録を見る'),
        ('🔑 アカウント', '名前・パスワードのリセット'),
        ('⚙️ 設定', '保存期間・夜勤のペア'),
    ]
    rules = ['仮のパスワードは、本人に口で伝えます。紙に書いて置かないでください。', '自分のパスワードを忘れたら、サーバーのパソコンで reset-password.bat をダブルクリックします。', 'サーバーのパソコンは、Windowsのパスワードで鍵をかけておきます。']
    return page('ケアマネジャーのみなさんへ', 'ケアマネジャーのページに アカウント・ご意見の印刷が 加わりました', news, 'メニューの見かた', rows, img('k-tabs', 64), rules)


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
