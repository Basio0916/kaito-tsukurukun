"""PDF 出力用の同梱フォント(public/fonts/NotoSerifJP-Regular.subset.woff2)を作る。

元は Noto Serif JP Regular(SIL Open Font License 1.1、予約フォント名なし)。
字種を JIS X 0208・0212・0213 と CP932 の拡張漢字(髙・﨑など)に絞り、縦書き字形の
機能(vert / vrt2)を残した woff2 にする。PDF には字形の輪郭だけを描くので、ヒントは捨てる。

使い方:
  1. 元フォントを取得する
     curl -L -o /tmp/NotoSerifJP-Regular.otf \
       https://github.com/notofonts/noto-cjk/raw/main/Serif/SubsetOTF/JP/NotoSerifJP-Regular.otf
  2. fonttools を入れる(仮想環境推奨)
     pip install fonttools brotli
  3. 生成する
     python3 scripts/make-pdf-font.py /tmp/NotoSerifJP-Regular.otf
ライセンス文は同じリポジトリの Serif/LICENSE を public/fonts/NotoSerifJP-OFL.txt として置く。
"""

import sys
from pathlib import Path

from fontTools import subset

OUT = Path(__file__).resolve().parent.parent / "public" / "fonts" / "NotoSerifJP-Regular.subset.woff2"


def euc_chars(codec: str) -> set[str]:
    out: set[str] = set()
    for prefix in ([], [0x8F]):  # 2 バイト(0208 / 0213 第 1 面)と 3 バイト(0212 / 0213 第 2 面)
        for b1 in range(0xA1, 0xFF):
            for b2 in range(0xA1, 0xFF):
                try:
                    out.update(bytes(prefix + [b1, b2]).decode(codec))
                except UnicodeDecodeError:
                    pass
    return out


def cp932_chars() -> set[str]:
    out: set[str] = set()
    for b1 in [*range(0x81, 0xA0), *range(0xE0, 0xFD)]:
        for b2 in [*range(0x40, 0x7F), *range(0x80, 0xFD)]:
            try:
                out.update(bytes([b1, b2]).decode("cp932"))
            except UnicodeDecodeError:
                pass
    return out


def charset() -> str:
    s = {chr(c) for c in range(0x20, 0x7F)}       # ASCII
    s |= {chr(c) for c in range(0xA0, 0x100)}     # Latin-1
    s |= {chr(c) for c in range(0xFF61, 0xFFA0)}  # 半角カナ
    s |= euc_chars("euc_jp") | euc_chars("euc_jis_2004") | cp932_chars()
    s |= set("①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳〜～・")
    return "".join(sorted(s))


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: python3 scripts/make-pdf-font.py <NotoSerifJP-Regular.otf>")
    text = charset()
    opts = subset.Options()
    opts.layout_features = ["vert", "vrt2"]
    opts.hinting = False
    opts.desubroutinize = True  # woff2 では展開したほうが小さくなる(実測 3.03MB → 2.85MB)
    opts.flavor = "woff2"
    font = subset.load_font(sys.argv[1], opts)
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(font, str(OUT), opts)
    print(f"{OUT} ({len(text)} chars, {OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
