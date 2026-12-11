#!/usr/bin/env python3
"""アプリで使っている絵文字だけを入れた小さな絵文字フォント（public/fonts/kaigo-emoji.woff2）を作る。

Raspberry Pi OS など、絵文字のフォントが入っていない端末でも、メニューのアイコン（📅 👤 🗓 …）が
出るようにするため。端末に絵文字フォントがあるときは使われない（public/emoji.js が判断する）。

使い方（画面に新しい絵文字を足したら、もう一度実行する）:
    pip install fonttools brotli
    python3 tools/build-emoji-font.py [元のフォント]
元のフォント: Noto Color Emoji（SIL Open Font License 1.1）。省略すると
/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf（Debian/Ubuntu の fonts-noto-color-emoji）を使う。
"""
import os
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "public")
OUT_DIR = os.path.join(PUBLIC, "fonts")
OUT = os.path.join(OUT_DIR, "kaigo-emoji.woff2")
RANGES_JS = os.path.join(OUT_DIR, "kaigo-emoji-ranges.js")
SRC = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"
FAMILY = "KaigoEmoji"

# 基本面（BMP）で、ふつうに絵文字として表示される文字（Unicode の Emoji_Presentation=Yes）
BMP_EMOJI_PRESENTATION = [
    (0x231A, 0x231B), (0x23E9, 0x23EC), (0x23F0, 0x23F0), (0x23F3, 0x23F3), (0x25FD, 0x25FE),
    (0x2614, 0x2615), (0x2648, 0x2653), (0x267F, 0x267F), (0x2693, 0x2693), (0x26A1, 0x26A1),
    (0x26AA, 0x26AB), (0x26BD, 0x26BE), (0x26C4, 0x26C5), (0x26CE, 0x26CE), (0x26D4, 0x26D4),
    (0x26EA, 0x26EA), (0x26F2, 0x26F3), (0x26F5, 0x26F5), (0x26FA, 0x26FA), (0x26FD, 0x26FD),
    (0x2705, 0x2705), (0x270A, 0x270B), (0x2728, 0x2728), (0x274C, 0x274C), (0x274E, 0x274E),
    (0x2753, 0x2755), (0x2757, 0x2757), (0x2795, 0x2797), (0x27B0, 0x27B0), (0x27BF, 0x27BF),
    (0x2B1B, 0x2B1C), (0x2B50, 0x2B50), (0x2B55, 0x2B55),
]


def bmp_emoji(cp):
    return any(a <= cp <= b for a, b in BMP_EMOJI_PRESENTATION)


def collect():
    """public/ の HTML・JS・CSS から、絵文字として使っている文字を集める"""
    used = set()
    for dirpath, _, files in os.walk(PUBLIC):
        if os.path.relpath(dirpath, PUBLIC).split(os.sep)[0] in ("vendor", "furigana", "fonts"):
            continue
        for name in files:
            if not name.endswith((".html", ".js", ".css")):
                continue
            with open(os.path.join(dirpath, name), encoding="utf-8") as f:
                text = f.read()
            for i, ch in enumerate(text):
                cp = ord(ch)
                nxt = text[i + 1] if i + 1 < len(text) else ""
                # 補助面の絵文字・ふつうに絵文字の文字・うしろに「絵文字で表示」(U+FE0F) がつく文字
                if cp >= 0x1F000 or bmp_emoji(cp) or (nxt == "️" and cp >= 0x2000):
                    used.add(cp)
    return used


def ranges(cps):
    out = []
    for cp in sorted(cps):
        if out and cp == out[-1][1] + 1:
            out[-1][1] = cp
        else:
            out.append([cp, cp])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)


def main():
    if not os.path.exists(SRC):
        sys.exit(f"元のフォントがありません: {SRC}\n  Debian/Ubuntu: sudo apt install fonts-noto-color-emoji")
    font = TTFont(SRC)
    cmap = font.getBestCmap()
    used = collect()
    missing = sorted(cp for cp in used if cp not in cmap)
    cps = sorted(cp for cp in used if cp in cmap)
    # 絵文字の組み合わせ（ZWJ・異体字セレクタ）も残す
    extra = [cp for cp in (0x200D, 0xFE0F) if cp in cmap]

    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.name_languages = ["*"]
    opts.notdef_outline = False
    opts.drop_tables += ["DSIG"]
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=cps + extra)
    sub.subset(font)
    # 改変版なので、元とは別の名前にする（SIL OFL）
    for rec in font["name"].names:
        if rec.nameID in (1, 4, 16):
            rec.string = FAMILY
        elif rec.nameID == 6:
            rec.string = FAMILY
    os.makedirs(OUT_DIR, exist_ok=True)
    font.flavor = "woff2"
    font.save(OUT)
    with open(RANGES_JS, "w", encoding="utf-8") as f:
        f.write("// tools/build-emoji-font.py が作るファイル（手で直さない）\n")
        f.write(f"window.KAIGO_EMOJI_RANGES = '{ranges(cps + extra)}';\n")
    print(f"✓ {OUT}  ({os.path.getsize(OUT) // 1024} KB, 絵文字 {len(cps)} 字)")
    if missing:
        print("  フォントにない文字（そのまま）: " + " ".join(chr(c) for c in missing))


if __name__ == "__main__":
    main()
