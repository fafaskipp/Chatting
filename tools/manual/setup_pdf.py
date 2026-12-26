#!/usr/bin/env python3
# SETUP-WINDOWS.md（Windows への入れかた・アップデート）を、A4 の PDF にする — 開発用
#   python3 tools/manual/setup_pdf.py      → docs/setup-windows-ja.pdf（日本語）と docs/setup-windows-id.pdf（インドネシア語）
# 見た目は説明書と同じ：白い紙・黒い字・青1色（BIZ UDPゴシック）。ページ番号は下に入る
import asyncio
import datetime
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[2]
import sys
LANGS = {
    'ja': dict(src=ROOT / 'SETUP-WINDOWS-ja.md', out=ROOT / 'docs' / 'setup-windows-ja.pdf', label='付録',
               title='Windows への入れかたとアップデート'),
    'id': dict(src=ROOT / 'SETUP-WINDOWS.md', out=ROOT / 'docs' / 'setup-windows-id.pdf', label='LAMPIRAN',
               title='Panduan pemasangan dan update untuk Windows'),
}
FONTS = (ROOT / 'public' / 'fonts').as_uri()

CSS = f'''
@font-face {{ font-family: "BIZ UDPGothic Kaigo"; font-weight: 400; src: url({FONTS}/biz-udpgothic-jp-400.woff2) format("woff2"); }}
@font-face {{ font-family: "BIZ UDPGothic Kaigo"; font-weight: 700; src: url({FONTS}/biz-udpgothic-jp-700.woff2) format("woff2"); }}
@page {{ size: A4; margin: 16mm 15mm 18mm; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; color: #1b2430; font: 10.5pt/1.65 "BIZ UDPGothic Kaigo", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif; }}
.meta {{ display: flex; justify-content: space-between; font-size: 9pt; color: #1f5fd1; font-weight: 700; letter-spacing: .08em; }}
.meta span:last-child {{ color: #556070; font-weight: 400; letter-spacing: 0; }}
h1 {{ font-size: 21pt; line-height: 1.3; margin: 4px 0 14px; padding-bottom: 10px; border-bottom: 1px solid #d8dee6; position: relative; }}
h1::after {{ content: ""; position: absolute; left: 0; bottom: -2px; width: 56px; height: 3px; background: #1f5fd1; }}
h2 {{ font-size: 14pt; margin: 22px 0 8px; padding-left: 10px; border-left: 4px solid #1f5fd1; break-after: avoid; }}
h3 {{ font-size: 12pt; margin: 16px 0 6px; break-after: avoid; }}
p {{ margin: 6px 0; }}
ol, ul {{ margin: 6px 0; padding-left: 1.6em; }}
li {{ margin: 3px 0; }}
li > ul {{ margin: 2px 0; }}
code {{ font-family: "BIZ UDPGothic Kaigo", Consolas, monospace; background: #f4f6f9; border: 1px solid #e1e6ee; border-radius: 4px; padding: 0 4px; font-size: .95em; }}
a {{ color: #1f5fd1; text-decoration: none; word-break: break-all; }}
hr {{ border: none; border-top: 1px solid #d8dee6; margin: 16px 0; }}
blockquote {{ margin: 10px 0; padding: 8px 14px; background: #eef3fc; border-left: 4px solid #1f5fd1; border-radius: 4px; }}
blockquote p {{ margin: 0; }}
table {{ width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 10pt; break-inside: auto; }}
th {{ background: #f4f6f9; text-align: left; padding: 6px 8px; border-bottom: 2px solid #1b2430; }}
td {{ padding: 6px 8px; border-bottom: 1px solid #d8dee6; vertical-align: top; }}
tr {{ break-inside: avoid; }}
strong {{ font-weight: 700; }}
'''


def build_html(lang):
    L = LANGS[lang]
    md = L['src'].read_text(encoding='utf-8')
    # GitHub と同じに見えるように直す：3つの空白で始まる入れ子のリストは4つに、文のすぐ下のリストの前には空行を入れる
    lines = []
    for line in md.split('\n'):
        m = re.match(r'^( {2,3})([-*] |\d+\. )', line)
        if m:
            line = '    ' + line[len(m.group(1)):]
        if re.match(r'^[-*] ', line) and lines and lines[-1].strip() and not re.match(r'^\s*([-*] |\d+\. )', lines[-1]):
            lines.append('')
        lines.append(line)
    body = markdown.markdown('\n'.join(lines), extensions=['tables', 'sane_lists'])
    today = datetime.date.today()
    date = f'{today.year}年{today.month}月{today.day}日' if lang == 'ja' else f'per {today.day}/{today.month}/{today.year}'
    head = f'<div class="meta"><span>{L["label"]}</span><span>介護日記（8ユニット版）　{date}</span></div>'
    return f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><title>{L["title"]}</title><style>{CSS}</style></head><body>{head}{body}</body></html>'


async def make(lang):
    L = LANGS[lang]
    from playwright.async_api import async_playwright
    tmp = ROOT / 'docs' / '.setup-windows-tmp.html'
    tmp.write_text(build_html(lang), encoding='utf-8')
    try:
        async with async_playwright() as pw:
            br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
            p = await br.new_page()
            await p.goto(tmp.as_uri())
            await p.evaluate('document.fonts.ready')
            await p.wait_for_timeout(600)
            await p.pdf(
                path=str(L['out']), format='A4', print_background=True, prefer_css_page_size=True,
                display_header_footer=True, header_template='<span></span>',
                footer_template='<div style="width:100%;font-size:8pt;color:#556070;padding:0 15mm;display:flex;justify-content:space-between"><span>介護日記　' + L['title'] + '</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
            )
            await br.close()
    finally:
        tmp.unlink(missing_ok=True)
    print('  PDF', L['out'].name)


for lang in (sys.argv[1:] or ['ja', 'id']):
    asyncio.run(make(lang))
